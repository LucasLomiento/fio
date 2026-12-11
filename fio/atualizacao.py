"""Atualização a partir de uma pasta (só no Fio.exe instalado, no Windows).

O Fio não procura versões na internet. Ele olha uma pasta (por padrão a pasta onde o pacote\\windows\\montar.ps1
deixou o instalador que você usou; muda em Ajustes > Atualizações), acha o Fio-<x.y.z>-setup.exe mais novo que a
versão dele e confere o <setup>.sha256 ao lado antes de oferecer. Instalar fecha o Fio e, assim que ele fecha, roda o
instalador calado; no fim o instalador abre o Fio de novo (o /REABRIR=1 do pacote\\windows\\fio.iss).
"""
from __future__ import annotations

import hashlib
import os
import re
import subprocess
import sys
from typing import Optional

from . import __version__
from . import sistema

INTERVALO = 30 * 60   # além de ao abrir e do "Procurar agora"
ARGS_INSTALADOR = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/CURRENTUSER", "/NORESTART", "/REABRIR=1"]
_NOME = re.compile(r"^fio-(\d+)\.(\d+)\.(\d+)-setup\.exe$", re.I)


def disponivel() -> bool:
    """Só o Fio.exe instalado no Windows se atualiza assim; rodando do código, é o git que atualiza.
    FIO_ATUALIZACAO=1 liga rodando do código (testes)."""
    if os.environ.get("FIO_ATUALIZACAO") == "1":
        return True
    return sistema.WINDOWS and bool(getattr(sys, "frozen", False))


def versao(s: str) -> Optional[tuple[int, int, int]]:
    m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", (s or "").strip())
    return (int(m[1]), int(m[2]), int(m[3])) if m else None


def texto_versao(v: tuple[int, int, int]) -> str:
    return ".".join(map(str, v))


def atual() -> tuple[int, int, int]:
    return versao(__version__) or (0, 0, 0)


def versao_do_instalador(nome: str) -> Optional[tuple[int, int, int]]:
    m = _NOME.match(nome or "")
    return (int(m[1]), int(m[2]), int(m[3])) if m else None


def pasta_padrao() -> Optional[str]:
    """A pasta onde o montar.ps1 deixou o instalador (ele grava o caminho no atualizacoes.txt, ao lado do Fio.exe)."""
    try:
        with open(os.path.join(os.path.dirname(sys.executable), "atualizacoes.txt"), encoding="utf-8-sig") as f:
            return f.readline().strip() or None
    except OSError:
        return None


def listar(pasta: str) -> list[tuple[tuple[int, int, int], str]]:
    """[(versão, caminho)] dos instaladores da pasta, do mais novo para o mais velho."""
    out = []
    for nome in os.listdir(pasta):
        v = versao_do_instalador(nome)
        caminho = os.path.join(pasta, nome)
        if v and os.path.isfile(caminho):
            out.append((v, caminho))
    return sorted(out, reverse=True)


def ler_sha256(texto: str) -> Optional[str]:
    """O hash do .sha256 (o formato do sha256sum: "<hash>  <nome>"), em minúsculas."""
    h = (texto or "").strip().split()[:1]
    return h[0].lower() if h and re.fullmatch(r"[0-9a-fA-F]{64}", h[0]) else None


def sha256_do_arquivo(caminho: str) -> str:
    h = hashlib.sha256()
    with open(caminho, "rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def conferir(setup: str) -> Optional[str]:
    """None se o instalador confere com o .sha256 ao lado; senão, o motivo."""
    try:
        with open(setup + ".sha256", encoding="utf-8-sig") as f:
            esperado = ler_sha256(f.read())
    except OSError:
        return "falta o .sha256 ao lado do instalador"
    if not esperado:
        return "o .sha256 ao lado do instalador não tem um hash"
    try:
        if sha256_do_arquivo(setup) != esperado:
            return "o instalador não confere com o .sha256 (incompleto ou mudado)"
    except OSError as e:
        return f"não consegui ler o instalador ({e})"
    return None


def procurar(pasta: Optional[str], versao_atual: Optional[tuple[int, int, int]] = None) -> dict:
    """O que a pasta tem. estado: sem_pasta | erro | vazia | em_dia | nova | nao_confere."""
    agora = versao_atual or atual()
    if not pasta:
        return {"estado": "sem_pasta", "texto": "Escolha a pasta onde ficam os instaladores do Fio."}
    if not os.path.isdir(pasta):
        return {"estado": "erro", "texto": "A pasta não existe (ou não dá para abrir)."}
    try:
        lista = listar(pasta)
    except OSError as e:
        return {"estado": "erro", "texto": f"Não consegui ler a pasta ({e})."}
    if not lista:
        return {"estado": "vazia", "texto": "Nenhum Fio-<versão>-setup.exe nesta pasta."}
    v, setup = lista[0]
    if v <= agora:
        return {"estado": "em_dia", "texto": f"Você está na versão mais nova ({texto_versao(agora)})."}
    motivo = conferir(setup)
    if motivo:
        return {"estado": "nao_confere", "versao": texto_versao(v),
                "texto": f"A versão {texto_versao(v)} está na pasta, mas {motivo}: não dá para instalar."}
    return {"estado": "nova", "versao": texto_versao(v), "setup": setup,
            "texto": f"Versão {texto_versao(v)} disponível."}


def instalar_quando_fechar(setup: str) -> None:
    """Deixa pronto o instalador calado, para rodar assim que este Fio fechar: o instalador desiste se o Fio estiver
    aberto (o AppMutex do fio.iss), então quem espera é um PowerShell solto, fora do Fio, sem janela."""
    if conferir(setup):
        raise RuntimeError("o instalador não confere com o .sha256")
    args = ",".join("'" + a + "'" for a in ARGS_INSTALADOR)
    ps = (f"Wait-Process -Id {os.getpid()} -Timeout 120 -ErrorAction SilentlyContinue; "
          f"Start-Process -FilePath '{setup.replace(chr(39), chr(39) * 2)}' -ArgumentList {args}")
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


def escolher_pasta(inicial: Optional[str] = None) -> Optional[str]:
    """A janela de escolher pasta do Windows (pelo PowerShell). None se cancelou."""
    if not sistema.WINDOWS:
        return None
    ini = (inicial or "").replace("'", "''")
    ps = ("Add-Type -AssemblyName System.Windows.Forms; "
          "$d = New-Object System.Windows.Forms.FolderBrowserDialog; "
          "$d.Description = 'Pasta com os instaladores do Fio (Fio-<versão>-setup.exe)'; "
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
