"""Caminhos literais de comandos registrados pelos assistentes. Não abre arquivos nem executa o texto."""
from __future__ import annotations

import ntpath
import posixpath
import re


_MUDAR = {"cd", "chdir", "sl", "set-location", "pushd", "push-location"}
_ARQUIVOS = {"get-content", "set-content", "add-content", "get-childitem", "get-item", "new-item",
             "remove-item", "copy-item", "move-item", "test-path", "resolve-path", "select-string",
             "gc", "gci", "cat", "type", "dir", "ls", "cp", "mv", "rm", "mkdir"}
_POSIX = {"cd", "pushd", "popd", "ls", "cp", "mv", "cat", "rm", "mkdir", "git"}
# Evita interpretar o corpo de scripts, comentários de bloco e here-strings como comandos.
_BLOCO = re.compile(r"""<<|<#|@["']\s*[\r\n]""")


def _frases(comando, windows):
    """Separa os comandos sem quebrar nomes com espaços ou pontuação entre aspas."""
    palavras, palavra, aspas = [], [], ""
    escape = "\x60" if windows else "\\"
    i = 0
    while i < len(comando):
        c = comando[i]
        i += 1
        if c == escape and aspas != "'" and i < len(comando):
            c = comando[i]
            i += 1
            if c != "\n":
                palavra.append(c)
        elif aspas:
            if c != aspas:
                palavra.append(c)
            elif windows and i < len(comando) and comando[i] == c:
                palavra.append(c)
                i += 1
            else:
                aspas = ""
        elif c in "\"'":
            aspas = c
            palavra.append("")  # As aspas vazias também ocupam uma posição.
        elif c == "#" and not palavra:
            i = comando.find("\n", i)
            if i == -1:
                break
        elif c.isspace() or c in ";&|":
            if palavra:
                palavras.append("".join(palavra))
                palavra = []
            if c in ";&|\n" and palavras:
                yield palavras
                palavras = []
        else:
            palavra.append(c)
    if not aspas:
        if palavra:
            palavras.append("".join(palavra))
        if palavras:
            yield palavras


def _resolver(base, valor, path, home):
    # O diretório do processo que lê o histórico pode ser de outro usuário ou de outro sistema.
    if not valor or valor.startswith("-") or any(c in valor for c in "\0\n\r*<>"):
        return None
    if valor.startswith("~"):
        if not home or not path.isabs(home) or (valor != "~" and valor[1] not in ("/", path.sep)):
            return None
        valor = home + valor[1:]
    if path is ntpath:
        unidade, resto = path.splitdrive(valor)
        if ":" in resto or (unidade and not path.isabs(valor)) or re.search(r"%[^%]+%", valor):
            return None
    else:
        resto = valor
    if "$" in resto or "?" in resto or "\x60" in resto:
        return None
    alvo = path.normpath(path.join(base or "", valor))
    if path.isabs(alvo) and len(alvo) <= 32767:
        return alvo
    return None


def _argumentos(nome, args, windows):
    if windows:
        for n, arg in enumerate(args):
            chave, _, valor = arg.partition(":")
            if chave.lower() in ("-path", "-literalpath", "-filepath"):
                return [valor] if valor else args[n+1:n+2]
        if args and args[0].lower() == "/d" and nome in ("cd", "chdir"):
            args = args[1:]
        for i, arg in enumerate(args):
            if arg.lower() not in ("-raw", "-force", "-recurse", "-passthru"):
                args = args[i:]
                break
        # Em Set-Content, o segundo argumento pode ser o texto do arquivo.
        if nome == "select-string":
            return []
        if nome not in ("cp", "mv", "copy-item", "move-item"):
            return args[:1]
        return args[:2]
    if args and args[0] == "--":
        args = args[1:]
    if nome in _MUDAR:
        return args[:1]
    return [a for a in args if not a.startswith("-")]


def _comandos(comando, windows):
    for nome, *args in _frases(comando, windows):
        if not windows:
            if nome in _POSIX:
                yield nome, args
            continue
        nome = ntpath.basename(nome).lower().removesuffix(".exe")
        if nome in ("pwsh", "powershell", "cmd"):
            # Apenas o comando literal. Não expande variáveis nem decodifica scripts.
            opcoes = ("/c", "/k") if nome == "cmd" else ("-c", "-command")
            for i, arg in enumerate(args):
                if arg.lower() in opcoes:
                    trecho = args[i + 1:]
                    if trecho:
                        for verbo, *resto in (_frases(trecho[0], True) if len(trecho) == 1 else [trecho]):
                            yield verbo.lower().removesuffix(".exe"), resto
                    break
        else:
            yield nome, args


def caminhos(comando: str, cwd: str, *, windows: bool, home: str | None = None):
    """Resolve os caminhos conforme o sistema da sessão, inclusive quando o Fio lê o WSL pelo Windows."""
    if not isinstance(comando, str):
        return
    if inicio := _BLOCO.search(comando):
        comando = comando[:inicio.start()]
    path = ntpath if windows else posixpath
    aqui, pilha = cwd, []
    for nome, args in _comandos(comando, windows):
        if nome in ("popd", "pop-location"):
            aqui = pilha.pop() if pilha else None
        elif nome == "git":
            # O -C de git não muda a pasta dos comandos seguintes.
            base = aqui
            for i in range(0, len(args) - 1, 2):
                if args[i] != "-C":
                    break
                base = _resolver(base, args[i + 1], path, home)
                if base:
                    yield base
        elif nome in _MUDAR or nome in _ARQUIVOS:
            valores = _argumentos(nome, args, windows)
            if nome in _MUDAR:
                if nome in ("pushd", "push-location"):
                    pilha.append(aqui)
                aqui = _resolver(aqui, valores[0], path, home) if valores else None
                if aqui:
                    yield aqui
            else:
                for valor in valores:
                    if alvo := _resolver(aqui, valor, path, home):
                        yield alvo
