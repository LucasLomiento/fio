"""Históricos locais do Codex e Gemini no formato mínimo usado por projetos._ler.

Apenas as falas visíveis e caminhos de trabalho. Argumentos, diffs, resultados e
raciocínio nunca compõem o texto entregue à rotina.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import posixpath
import re

from . import comandos_projeto, segredos, sistema, wsl

CODEX, GEMINI = "Codex CLI", "Gemini CLI"
_MAX_LINHA = 512 * 1024  # imagens e saídas podem ter centenas de MB em uma linha
_MAX_JSON = 24 * 1024 * 1024
_INTERNO = re.compile(
    r"^(?:# AGENTS\.md instructions|<(?:(?:environment|session|hook)_context|instructions|INSTRUCTIONS|"
    r"system[-_]reminder|system|developer|turn_aborted|subagent_notification|agent_message|collaboration_mode|"
    r"permissions instructions|skills_instructions|user_instructions|task-notification|command-|local-command)"
    r"|Pedido do Fio \(texto em JSON\)|Responda ao pedido do Fio\.|This session is being continued from a previous)"
)
_WORKDIR = re.compile(r'''(?:["']?\bworkdir["']?\s*:\s*)(?:["'\x60]([^"'\x60\r\n]+)["'\x60]|load\(["']([^"']+)["']\))''')
_STORE = re.compile(r'''(?:^|\W)store\(["']([^"']+)["'],\s*["']([^"'\r\n]+)["']\)''')
_CMD_JS = re.compile(r'''\bexec_command\s*\(\s*\{\s*["']?cmd["']?\s*:\s*("(?:\\.|[^"\\])*")\s*[,}]''')
_PATCH = re.compile(r"^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$", re.M)


def agente(arquivo) -> str | None:
    p = Path(arquivo)
    if p.parent.name == "chats" and p.name.startswith("session-") and p.suffix in (".json", ".jsonl"):
        return GEMINI
    if p.name.startswith("rollout-") and p.suffix == ".jsonl":
        return CODEX
    return None


def conversas(desde=0, home: Path | None = None):
    """Arquivos de sessão modificados desde a data. Não percorre a pasta de trabalho."""
    if home is None:
        codex = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex").expanduser()
        base = Path(os.environ.get("GEMINI_CLI_HOME") or Path.home()).expanduser()
        gemini = base if base.name == ".gemini" else base / ".gemini"
    else:
        codex, gemini = home / ".codex", home / ".gemini"
    for pasta, padrao in ((codex / "sessions", "**/rollout-*.jsonl"),
                          (codex / "archived_sessions", "rollout-*.jsonl"),
                          (gemini / "tmp", "*/chats/session-*.json*")):
        try:
            for p in pasta.glob(padrao):
                try:
                    if agente(p) and not p.is_symlink() and p.is_file():
                        t = p.stat().st_mtime
                        if t >= desde:
                            yield str(p), t
                except OSError:
                    continue
        except OSError:
            continue  # Uma distribuição pode ter sido desligada durante a leitura.


def _objeto(bruto):
    try:
        x = json.loads(bruto)
        return x if isinstance(x, dict) else {}
    except (TypeError, ValueError, RecursionError):
        return {}


def _linhas(p, codex=False):
    with p.open("rb") as f:
        while linha := f.readline(_MAX_LINHA):
            if len(linha) == _MAX_LINHA and not linha.endswith(b"\n"):
                while linha and not linha.endswith(b"\n"):
                    linha = f.readline(_MAX_LINHA)
                continue
            if codex:
                # Ignore as linhas volumosas da ferramenta antes de decodificar o JSON.
                inicio = linha[:190]
                if (b"_call_output" in inicio or b'"reasoning"' in inicio or b'"world_state"' in inicio
                        or b'"token_count"' in inicio or b'"token_usage_record"' in inicio):
                    continue
            if item := _objeto(linha):
                yield item


def absoluto(caminho, cwd=None, distro=None):
    """Resolva relativos no sistema que escreveu a sessão. A conversão vem depois."""
    if not isinstance(caminho, str) or not caminho.strip() or any(c in caminho for c in "\0\r\n"):
        return None
    caminho = caminho.strip()
    if "$" in caminho and not caminho.lower().replace("/", "\\").startswith(("\\\\wsl$\\", "\\\\?\\unc\\wsl$\\")):
        return None
    if distro:
        if caminho == "~" or caminho.startswith("~/"):
            caminho = distro.home + caminho[1:]
        path = posixpath
    else:
        path = os.path
        caminho = path.expanduser(caminho)
    if cwd:
        caminho = path.join(cwd, caminho)
    if not path.isabs(caminho):
        return None
    return wsl.normal(caminho) if sistema.WINDOWS and not distro else path.normpath(caminho)


def local(caminho, distro):
    if not caminho or not isinstance(caminho, str):
        return None
    if distro:
        return distro.windows(caminho)
    return wsl.projeto(caminho) if sistema.WINDOWS else caminho


def _cabecalho_codex(cab, distro):
    meta = cab.get("payload")
    if cab.get("type") != "session_meta" or not isinstance(meta, dict):
        return None
    fonte = meta.get("source")
    if (meta.get("parent_thread_id") or meta.get("originator") == "codex_exec"
            or isinstance(fonte, dict) and "subagent" in fonte or fonte in ("exec", "subagent")):
        return None
    return absoluto(meta.get("cwd"), distro=distro)


def _pasta_gemini(p, cab, distro):
    if not cab or cab.get("kind") == "subagent" or cab.get("subagentMetadata"):
        return None
    pasta = p.parent.parent
    marca = pasta / ".project_root"
    if marca.is_file():
        with marca.open(encoding="utf-8", errors="replace") as f:
            return absoluto(f.read(4096).strip(), distro=distro)
    registro = pasta.parent.parent / "projects.json"
    if registro.is_file():
        with registro.open("rb") as f:
            projetos = _objeto(f.read(1024 * 1024)).get("projects")
        if isinstance(projetos, dict):
            for caminho, nome in projetos.items():
                if nome == pasta.name:
                    return absoluto(caminho, distro=distro)
    return absoluto(cab.get("cwd") or cab.get("projectRoot"), distro=distro)


def _json(p):
    with p.open("rb") as f:
        return _objeto(f.read(_MAX_JSON)) if os.fstat(f.fileno()).st_size <= _MAX_JSON else {}


def comeco(arquivo, distro=None) -> str | None:
    """Apenas sessões principais. Um identificador opaco do Gemini não é uma pasta."""
    p = Path(arquivo)
    try:
        if agente(p) == CODEX:
            return _cabecalho_codex(next(_linhas(p, True), {}), distro)
        if agente(p) == GEMINI:
            return _pasta_gemini(p, _json(p) if p.suffix == ".json" else next(_linhas(p), {}), distro)
    except OSError:
        pass
    return None


def _texto(conteudo):
    partes = conteudo if isinstance(conteudo, list) else [conteudo]
    textos = []
    for parte in partes:
        if isinstance(parte, dict):
            if parte.get("thought") or parte.get("type") not in (None, "text", "Text", "input_text", "output_text"):
                continue
            parte = parte.get("text")
        if isinstance(parte, str) and parte.strip() and not _INTERNO.match(parte.strip()):
            textos.append(parte.strip())
    return "\n".join(textos)


def _fala(tipo, data, cwd, texto):
    valor = segredos.esconder(texto)
    conteudo = valor if tipo == "user" else [{"type": "text", "text": valor}]
    return {"type": tipo, "cwd": cwd, "timestamp": data, "message": {"content": conteudo}}


def _ferramenta(data, cwd, nome, caminho):
    bloco = {"type": "tool_use", "name": nome, "input": {"file_path": caminho}}
    return {"type": "assistant", "cwd": cwd, "timestamp": data, "message": {"content": [bloco]}}


def _caminhos(nome, args, bruto, cwd, variaveis, distro):
    """Retém caminhos literais. Não executa nem repassa o código das ferramentas."""
    if not isinstance(args, dict):
        return
    base = absoluto(args.get("workdir") or args.get("directory") or args.get("cwd"), cwd, distro)
    if base:
        yield "Bash", base
    for chave in ("file_path", "path", "absolute_path"):
        if caminho := absoluto(args.get(chave), base or cwd, distro):
            yield ("Edit" if nome in ("write_file", "replace", "edit_file") else "Read"), caminho
    cmd = args.get("cmd") or args.get("command") or bruto
    if isinstance(cmd, list):
        cmd = cmd[-1] if cmd else ""
    if not isinstance(cmd, str):
        return
    if nome == "exec":
        # Apenas o valor literal de cmd. Tratar o código inteiro como shell
        # confundiria exemplos, comentários e o texto dos patches com comandos.
        for bruto_cmd in _CMD_JS.findall(cmd):
            try:
                literal = json.loads(bruto_cmd)
            except ValueError:
                continue
            yield from _caminhos("exec_command", {"cmd": literal}, None, cwd, variaveis, distro)
        for chave, valor in _STORE.findall(cmd):
            if caminho := absoluto(valor, distro=distro):
                variaveis[chave] = caminho
        for literal, chave in _WORKDIR.findall(cmd):
            if caminho := absoluto(literal or variaveis.get(chave), cwd, distro):
                yield "Bash", caminho
        cmd = cmd.replace("\\n", "\n").replace('\\"', '"')
    if nome in ("apply_patch", "exec", "shell", "shell_command", "exec_command", "run_shell_command"):
        for nome_arquivo in _PATCH.findall(cmd):
            if caminho := absoluto(nome_arquivo, base or cwd, distro):
                yield "Edit", caminho
    if nome in ("shell", "shell_command", "exec_command", "run_shell_command"):
        for caminho in comandos_projeto.caminhos(cmd, base or cwd, windows=sistema.WINDOWS and not distro,
                                                 home=distro.home if distro else os.path.expanduser("~")):
            yield "Bash", caminho


def _codex(p, distro):
    linhas = _linhas(p, True)
    cwd = _cabecalho_codex(next(linhas, {}), distro)
    if not cwd:
        return
    variaveis = {}
    # Há duas representações da fala no arquivo. Dê preferência à que a tela recebeu.
    pendente, conclusao, ativo = None, None, False
    ultimo_pedido = None
    for o in linhas:
        data, tipo, x = o.get("timestamp"), o.get("type"), o.get("payload")
        if not isinstance(x, dict) or not isinstance(data, str):
            continue
        if tipo == "turn_context":
            cwd = absoluto(x.get("cwd"), distro=distro) or cwd
            continue
        if tipo not in ("event_msg", "response_item"):
            continue
        k = x.get("type")
        if tipo == "response_item" and k not in ("message", "custom_tool_call", "function_call"):
            continue
        if k == "item_completed":
            x = x.get("item")
            if not isinstance(x, dict):
                continue
            k = x.get("type")
        if k in ("task_started", "turn_aborted"):
            if conclusao and k == "task_started":
                yield _fala("assistant", *conclusao)
            pendente, conclusao, ativo = None, None, False
            ultimo_pedido = None
            continue
        if k in ("user_message", "UserMessage") or k == "message" and x.get("role") == "user":
            if conclusao:
                yield _fala("assistant", *conclusao)
                conclusao = None
            texto = _texto(x.get("message") or x.get("content"))
            if ativo and texto == ultimo_pedido:
                continue
            if k == "message":
                # Versões sem evento de usuário separado têm apenas a mensagem visível.
                pendente = (data, cwd, texto) if texto else None
            else:
                pendente, ativo = None, bool(texto)
                if ativo:
                    ultimo_pedido = texto
                    yield _fala("user", data, cwd, texto)
            continue
        if k not in ("function_call", "custom_tool_call", "message", "task_complete", "agent_message", "AgentMessage"):
            continue
        if k == "message" and x.get("role") != "assistant":
            continue
        if pendente:
            ultimo_pedido = pendente[2]
            yield _fala("user", *pendente)
            pendente, ativo = None, True
        if not ativo:
            continue
        if k in ("function_call", "custom_tool_call"):
            args = x.get("arguments", {})
            if isinstance(args, str):
                args = _objeto(args)
            for nome, caminho in dict.fromkeys(_caminhos(x.get("name"), args, x.get("input"), cwd, variaveis, distro)):
                yield _ferramenta(data, cwd, nome, caminho)
        elif k == "task_complete":
            if texto := _texto(x.get("last_agent_message")):
                conclusao = (data, cwd, texto)
            if conclusao:
                yield _fala("assistant", *conclusao)
            conclusao, ativo = None, False
        elif x.get("phase") in (None, "final_answer") and x.get("recipient") in (None, "all"):
            if texto := _texto(x.get("message") or x.get("content")):
                conclusao = (data, cwd, texto)
    if pendente:
        yield _fala("user", *pendente)
    if conclusao:
        yield _fala("assistant", *conclusao)


def _gemini(p, distro):
    if p.suffix == ".json":
        cab = _json(p)
        mensagens = cab.get("messages")
        if not isinstance(mensagens, list):
            return
    else:
        mensagens = _linhas(p)
        cab = next(mensagens, {})
    cwd = _pasta_gemini(p, cab, distro)
    if not cwd:
        return
    # O JSONL é incremental. Um recuo exclui a mensagem indicada e as seguintes.
    # Guarde só eventos compactos, sem reter as respostas das ferramentas.
    falas, posicoes = [], {}
    humano = False
    for m in mensagens:
        if not isinstance(m, dict):
            continue
        if isinstance(m.get("$rewindTo"), str):
            limite = posicoes.get(m["$rewindTo"], 0)
            del falas[limite:]
            posicoes = {chave: i for chave, i in posicoes.items() if i < limite}
            humano = False
            continue
        if not isinstance(m.get("timestamp"), str):
            continue
        data = m["timestamp"]
        if isinstance(m.get("id"), str):
            posicoes[m["id"]] = len(falas)
        if m.get("type") == "user":
            texto = _texto(m.get("displayContent") or m.get("content"))
            humano = bool(texto and not texto.startswith(("/", "?")))
            if humano:
                falas.append(_fala("user", data, cwd, texto))
        elif m.get("type") == "gemini" and humano:
            chamadas = m.get("toolCalls")
            if isinstance(chamadas, list) and chamadas:
                for c in chamadas:
                    if not isinstance(c, dict) or c.get("status") in ("error", "cancelled"):
                        continue
                    for nome, caminho in _caminhos(c.get("name"), c.get("args"), None, cwd, {}, distro):
                        falas.append(_ferramenta(data, cwd, nome, caminho))
            elif texto := _texto(m.get("content")):
                falas.append(_fala("assistant", data, cwd, texto))
    yield from falas


def eventos(arquivo, distro=None):
    try:
        tipo = agente(arquivo)
        if tipo == CODEX:
            yield from _codex(Path(arquivo), distro)
        elif tipo == GEMINI:
            yield from _gemini(Path(arquivo), distro)
    except OSError:
        return
