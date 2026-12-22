"""Controle de versões e instalação no Windows, pelo GitHub ou por uma pasta local."""
from __future__ import annotations

import hashlib
import os
import re
import subprocess
import sys

from . import __version__, sistema
from .idioma import T

INTERVALO = 30 * 60   # além de ao abrir e do "Verificar agora"
ARGS_INSTALADOR = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/CURRENTUSER", "/NORESTART", "/REABRIR=1"]
_NOME = re.compile(r"^fio-(\d+)\.(\d+)\.(\d+)-setup\.exe$", re.I)


def disponivel() -> bool:
    opcao = os.environ.get("FIO_ATUALIZACAO")
    if opcao in ("0", "1"):
        return opcao == "1"
    # Prévias e testes com dados fictícios não devem consultar a rede.
    if os.environ.get("FIO_SEM_PONTE") == "1" or os.environ.get("FIO_APP_ID") not in (None, "io.writechoice.fio"):
        return False
    return sistema.WINDOWS or sys.platform.startswith("linux")


def versao(s: str) -> tuple[int, int, int] | None:
    m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", (s or "").strip())
    return (int(m[1]), int(m[2]), int(m[3])) if m else None


def texto_versao(v: tuple[int, int, int]) -> str:
    return ".".join(map(str, v))


def atual() -> tuple[int, int, int]:
    return versao(__version__) or (0, 0, 0)


def versao_do_instalador(nome: str) -> tuple[int, int, int] | None:
    m = _NOME.match(nome or "")
    return (int(m[1]), int(m[2]), int(m[3])) if m else None


def listar(pasta: str) -> list[tuple[tuple[int, int, int], str]]:
    """[(versão, caminho)] dos instaladores da pasta, do mais novo para o mais velho."""
    out = []
    for nome in os.listdir(pasta):
        v = versao_do_instalador(nome)
        caminho = os.path.join(pasta, nome)
        if v and os.path.isfile(caminho):
            out.append((v, caminho))
    return sorted(out, reverse=True)


def ler_sha256(texto: str) -> str | None:
    """O hash do .sha256 (o formato do sha256sum: "<hash>  <nome>"), em minúsculas."""
    h = (texto or "").strip().split()[:1]
    return h[0].lower() if h and re.fullmatch(r"[0-9a-fA-F]{64}", h[0]) else None


def sha256_do_arquivo(caminho: str) -> str:
    h = hashlib.sha256()
    with open(caminho, "rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def _hash_local(setup: str) -> str:
    try:
        with open(setup + ".sha256", encoding="utf-8-sig") as f:
            esperado = ler_sha256(f.read(4096))
    except (OSError, UnicodeError) as e:
        raise ValueError(T("falta o .sha256 ao lado do instalador")) from e
    if not esperado:
        raise ValueError(T("o .sha256 ao lado do instalador não tem um hash"))
    if sha256_do_arquivo(setup) != esperado:
        raise ValueError(T("o instalador não confere com o .sha256"))
    return esperado


def procurar(pasta: str | None, versao_atual: tuple[int, int, int] | None = None) -> dict:
    """O que a pasta tem. estado: sem_pasta | erro | vazia | em_dia | nova | nao_confere."""
    agora = versao_atual or atual()
    if not pasta:
        return {"estado": "sem_pasta", "texto": T("Escolha a pasta onde ficam os instaladores do Fio.")}
    if not os.path.isdir(pasta):
        return {"estado": "erro", "texto": T("A pasta não existe (ou não dá para abrir).")}
    try:
        lista = listar(pasta)
    except OSError as e:
        return {"estado": "erro", "texto": T("Não consegui ler a pasta ({erro}).", erro=e)}
    if not lista:
        return {"estado": "vazia", "texto": T("Nenhum Fio-<versão>-setup.exe nesta pasta.")}
    v, setup = lista[0]
    if v <= agora:
        return {"estado": "em_dia", "texto": T("O Fio está atualizado ({versao}).", versao=texto_versao(agora))}
    try:
        esperado = _hash_local(setup)
    except (OSError, ValueError) as e:
        return {"estado": "nao_confere", "versao": texto_versao(v),
                "texto": T("Não consegui confirmar a versão {versao} ({erro}).", versao=texto_versao(v), erro=e)}
    return {"estado": "nova", "versao": texto_versao(v), "_setup": setup, "_hash": esperado,
            "texto": T("Versão {versao} disponível.", versao=texto_versao(v))}


def _aspas_ps(texto: str) -> str:
    """Um texto para ir entre '…' no PowerShell. Ele também fecha a aspa com ‘ ’ ‚ ‛: todas são dobradas (um
    caminho como C:\\Users\\Ana D’Ávila acabaria a aspa no meio, e o script nem rodaria)."""
    return re.sub("(['\u2018\u2019\u201a\u201b])", r"\1\1", texto)


def instalar_quando_fechar(setup: str, esperado: str, *, temporario: bool = False) -> None:
    """Só entrega ao Inno Setup depois de liberar o AppMutex. A pasta local fica intacta."""
    if not re.fullmatch("[a-f0-9]{64}", esperado) or sha256_do_arquivo(setup) != esperado:
        raise ValueError(T("O instalador mudou depois da verificação. Procure de novo."))
    args = ",".join("'" + a + "'" for a in ARGS_INSTALADOR)
    caminho = _aspas_ps(setup)
    # Conferir de novo após a espera também protege pastas compartilhadas.
    limpar = ("Remove-Item -LiteralPath $arquivo -Force -ErrorAction SilentlyContinue; "
              "Remove-Item -LiteralPath (Split-Path -Parent $arquivo) -ErrorAction SilentlyContinue"
              if temporario else "")
    ps = (f"$arquivo = '{caminho}'; $ErrorActionPreference = 'Stop'; "
          "try { "
          f"$fio = Get-Process -Id {os.getpid()} -ErrorAction SilentlyContinue; "
          "if ($fio -and !$fio.WaitForExit(120000)) { throw 'Fio aberto' }; "
          f"if ((Get-FileHash -Algorithm SHA256 -LiteralPath $arquivo).Hash -ne '{esperado}') {{ throw 'SHA-256' }}; "
          f"$instalador = Start-Process -FilePath $arquivo -ArgumentList {args} -PassThru; "
          "$instalador.WaitForExit(); if ($instalador.ExitCode -ne 0) { throw 'Instalador' } "
          "} catch { Add-Type -AssemblyName System.Windows.Forms; "
          "[System.Windows.Forms.MessageBox]::Show('Falha ao atualizar o Fio. Abra o aplicativo e tente de novo.', 'Fio') "
          f"}} finally {{ {limpar} }}")
    # NEW_PROCESS_GROUP | NO_WINDOW. Sem DETACHED_PROCESS: sem console, o PowerShell nem chega a rodar. No Windows o
    # filho continua vivo quando o Fio fecha.
    flags = 0x00000200 | 0x08000000
    cmd = ["powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps]
    try:
        # fora do job do Fio, se der (um terminal que abriu o Fio pode ter um job que encerra tudo ao fechar)
        subprocess.Popen(cmd, creationflags=flags | 0x01000000, close_fds=True, stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError:
        subprocess.Popen(cmd, creationflags=flags, close_fds=True, stdin=subprocess.DEVNULL,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def escolher_pasta(inicial: str | None = None, descricao: str | None = None) -> str | None:
    """A janela de escolher pasta do Windows (pelo PowerShell). None se cancelou."""
    if not sistema.WINDOWS:
        return None
    ini = _aspas_ps(inicial or "")
    ps = ("Add-Type -AssemblyName System.Windows.Forms; "
          "$d = New-Object System.Windows.Forms.FolderBrowserDialog; "
          f"$d.Description = '{_aspas_ps(descricao or 'Pasta com os instaladores do Fio (Fio-<versão>-setup.exe)')}'; "
          "$d.UseDescriptionForTitle = $true; "
          f"if ('{ini}' -and (Test-Path -LiteralPath '{ini}')) {{ $d.SelectedPath = '{ini}' }}; "
          "$f = New-Object System.Windows.Forms.Form; $f.TopMost = $true; "
          "if ($d.ShowDialog($f) -eq 'OK') { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $d.SelectedPath }")
    try:
        p = subprocess.run(["powershell.exe", "-NoProfile", "-STA", "-Command", ps], capture_output=True,
                           encoding="utf-8", errors="replace", timeout=600, **sistema.SEM_JANELA)
        return (p.stdout or "").strip() or None
    except Exception:
        return None
