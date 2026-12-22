"""Instala o pacote Linux na pasta do usuário, sem executar instalar.sh nem alterar um clone."""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from contextlib import ExitStack
from pathlib import Path, PurePosixPath

from . import atualizacao, sistema
from .idioma import T
from .releases import Erro

LIMITE_EXTRAIDO = 256 * 1024 * 1024


def destino() -> Path:
    return Path.home() / ".local/lib/fio"


def _extrair(arquivo: Path, nova: Path, versao: str) -> None:
    # Não usamos extractall. Só arquivos normais dentro da raiz esperada, sem
    # links, permissões especiais ou caminhos controlando onde instalar.
    raiz = f"fio-{versao}-linux"
    total = 0
    with tarfile.open(arquivo, "r:gz") as tar:
        for i, membro in enumerate(tar):
            partes = PurePosixPath(membro.name).parts
            total += membro.size
            if (i >= 5000 or total > LIMITE_EXTRAIDO or membro.size < 0
                    or not partes or partes[0] != raiz or ".." in partes or ".git" in partes
                    or not (membro.isdir() or membro.isfile())):
                raise Erro(T("O pacote Linux é inválido. Nada foi instalado."))
            alvo = nova.joinpath(*partes[1:])
            if membro.isdir():
                alvo.mkdir(parents=True, exist_ok=True)
                continue
            alvo.parent.mkdir(parents=True, exist_ok=True)
            with tar.extractfile(membro) as origem, alvo.open("xb") as saida:
                shutil.copyfileobj(origem, saida)
            if membro.mode & 0o111:
                alvo.chmod(0o755)

    essenciais = ("bin/fio", "bin/fio-slack", "fio/__main__.py", "fio/__init__.py",
                  "ui/index.html", "ui/fio.svg", "instalar.sh", "VERSAO")
    if not all((nova / f).is_file() and (nova / f).stat().st_size for f in essenciais):
        raise Erro(T("Faltam arquivos no pacote Linux. Nada foi instalado."))
    init = (nova / "fio/__init__.py").read_text(encoding="utf-8")
    if ((nova / "VERSAO").read_text(encoding="utf-8").strip() != versao
            or not re.search(rf'''^__version__\s*=\s*["']{re.escape(versao)}["']\s*$''', init, re.M)):
        raise Erro(T("A versão do pacote Linux não confere. Nada foi instalado."))
    # A release pode exigir uma versão do Python mais recente que a da distro.
    # Confirme a sintaxe antes de importar o código recebido (em _abre_aqui).
    try:
        for fonte in (nova / "fio").rglob("*.py"):
            compile(fonte.read_bytes(), str(fonte), "exec", dont_inherit=True)
    except (SyntaxError, ValueError) as e:
        raise Erro(T("O pacote não é compatível com o Python deste computador. Nada foi instalado.")) from e
    for nome in ("bin/fio", "bin/fio-slack", "instalar.sh"):
        (nova / nome).chmod(0o755)
    if not os.access(nova / "bin/fio", os.X_OK):
        raise Erro(T("Não é possível abrir o Fio pela pasta de instalação."))
    _abre_aqui(nova)


def _abre_aqui(nova: Path) -> None:
    """A versão nova abre neste computador? Importa o que o bin/fio carrega (sem abrir a janela) num processo à
    parte, antes de trocar as pastas: um módulo ou uma biblioteca que falte não deixa a pessoa sem Fio."""
    try:
        p = subprocess.run([sys.executable or "python3", "-B", "-c",
                            "import sys; sys.path.insert(0, sys.argv[1]); import fio.__main__", str(nova)],
                           cwd=nova, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=60)
    except (OSError, subprocess.SubprocessError) as e:
        raise Erro(T("Esta versão não abre neste computador. Nada foi instalado.")) from e
    if p.returncode != 0:
        raise Erro(T("Esta versão não abre neste computador. Nada foi instalado."))


def _atalhos(app: Path, desfazer: ExitStack) -> None:
    """Atualiza os atalhos do próprio Fio. Nunca troca comandos de outro programa."""
    dados = Path(sistema.pasta_dados()).parent
    pasta_bin = Path.home() / ".local/bin"
    menu = dados / "applications/fio.desktop"
    icones = dados / "icons/hicolor/scalable/apps"
    for pasta in (pasta_bin, menu.parent, icones):
        pasta.mkdir(parents=True, exist_ok=True)
    for nome in ("fio", "fio-slack"):
        atalho = pasta_bin / nome
        alvo = app / "bin" / nome
        if atalho.is_symlink() and atalho.resolve() == alvo.resolve():
            continue
        if atalho.is_symlink() and atalho.resolve() == (Path(sistema.AQUI) / "bin" / nome).resolve():
            desfazer.callback(atalho.symlink_to, atalho.readlink())
            atalho.unlink()
        elif atalho.exists() or atalho.is_symlink():
            raise Erro(T("Já existe outro comando em {caminho}. Nada foi instalado.", caminho=atalho))
        atalho.symlink_to(alvo)
        desfazer.callback(atalho.unlink, missing_ok=True)

    def gravar(caminho: Path, conteudo: bytes):
        if caminho.is_symlink():
            raise Erro(T("O atalho {caminho} é um link personalizado. Nada foi instalado.", caminho=caminho.name))
        if caminho.exists():
            anterior = caminho.read_bytes()
            if anterior == conteudo:
                return
            desfazer.callback(caminho.write_bytes, anterior)
        else:
            desfazer.callback(caminho.unlink, missing_ok=True)
        caminho.write_bytes(conteudo)

    if menu.exists():
        texto = menu.read_text(encoding="utf-8")
        original = Path(sistema.AQUI) / "bin/fio"
        if str(app / "bin/fio") not in texto and _exec(app / "bin/fio") not in texto:
            # o atalho que o instalar.sh grava (o das versões antigas, sem aspas)
            antigo = next((a for a in (f"Exec={_exec(original)}\n", f"Exec={original}\n") if a in texto), None)
            if not antigo:
                raise Erro(T("O atalho do Fio foi personalizado. Nada foi instalado."))
            texto = texto.replace(antigo, f"Exec={_exec(app / 'bin/fio')}\n")
    else:
        texto = (f'[Desktop Entry]\nType=Application\nName=Fio\nExec={_exec(app / "bin/fio")}\n'
                 'Icon=fio\nTerminal=false\nCategories=Network;Utility;\nStartupWMClass=io.writechoice.fio\n')
    gravar(menu, texto.encode("utf-8"))
    for nome in ("fio.svg", "fio-symbolic.svg"):
        if (app / "ui" / nome).is_file():
            gravar(icones / nome, (app / "ui" / nome).read_bytes())
    # O Slack do menu e os links slack:// que o instalar.sh de um clone ligou ao fio-slack do clone passam para
    # a cópia instalada: apagar o clone depois não pode deixar o Slack sem abrir.
    lancador = Path(sistema.AQUI) / "bin/fio-slack"
    if Path(sistema.AQUI).resolve() != app.resolve():
        for nome in ("slack.desktop", "slack_slack.desktop", "com.slack.Slack.desktop"):
            entrada = menu.parent / nome
            if entrada.is_symlink() or not entrada.is_file():
                continue
            try:
                atual = entrada.read_text(encoding="utf-8")
            except (OSError, UnicodeError):
                continue
            antigo = next((a for a in (f"Exec={_exec(lancador)} ", f"Exec={lancador} ") if a in atual), None)
            if antigo:
                gravar(entrada, atual.replace(antigo, f"Exec={_exec(app / 'bin/fio-slack')} ").encode("utf-8"))


def _exec(caminho) -> str:
    """Um caminho no Exec= de um .desktop, como o instalar.sh grava: entre aspas (um espaço não separa o comando),
    com \\ " ` $ escapados e o % dobrado."""
    s = str(caminho).replace("\\", "\\" * 4)
    for c in '"`$':
        s = s.replace(c, "\\\\" + c)
    return '"' + s.replace("%", "%%") + '"'


def _versao_instalada(app: Path) -> tuple[int, int, int] | None:
    """A versão da pasta instalada: o VERSAO do pacote ou, numa cópia sem ele (o ZIP do GitHub instalado por um
    instalar.sh antigo), o __version__ do fio/__init__.py."""
    try:
        if (app / "VERSAO").is_file():
            return atualizacao.versao((app / "VERSAO").read_text(encoding="utf-8"))
        m = re.search(r'''^__version__\s*=\s*["'](\d+\.\d+\.\d+)["']\s*$''',
                      (app / "fio/__init__.py").read_text(encoding="utf-8"), re.M)
        return atualizacao.versao(m[1]) if m else None
    except (OSError, UnicodeError):
        return None


def instalar(arquivo: Path, versao: str) -> str:
    app = destino()
    if app.is_symlink() or (app / ".git").exists():
        raise Erro(T("A pasta de instalação é um link ou repositório. Nada foi alterado."))
    if Path(sistema.pasta_dados()).resolve().is_relative_to(app.resolve()):
        raise Erro(T("Os dados do Fio estão na pasta de instalação. Nada foi alterado."))
    if app.exists():
        instalada = _versao_instalada(app)
        if not instalada or not (app / "bin/fio").is_file():
            raise Erro(T("A pasta {caminho} não parece uma instalação do Fio. Nada foi alterado.", caminho=app))
        if instalada > atualizacao.versao(versao):
            raise Erro(T("A pasta de instalação já tem uma versão mais recente do Fio."))
    app.parent.mkdir(parents=True, exist_ok=True)
    # Renomear dentro do mesmo sistema de arquivos evita copiar por cima da versão em uso.
    with tempfile.TemporaryDirectory(dir=app.parent, prefix=".fio-novo-") as tmp:
        nova = Path(tmp) / "app"
        try:
            _extrair(arquivo, nova, versao)
        except (tarfile.TarError, EOFError, UnicodeError) as e:
            raise Erro(T("Não consegui abrir o pacote Linux. Nada foi instalado.")) from e
        anterior = app.parent / (Path(tmp).name + ".anterior")
        with ExitStack() as desfazer:
            if app.exists():
                app.rename(anterior)
                desfazer.callback(anterior.rename, app)
            nova.rename(app)
            desfazer.callback(app.rename, nova)
            _atalhos(app, desfazer)
            desfazer.pop_all()
        if anterior.exists():
            shutil.rmtree(anterior, ignore_errors=True)
    return str(app / "bin/fio")
