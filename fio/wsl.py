"""Históricos na conta padrão das distribuições WSL, acessados pelo Windows em modo de leitura."""
from __future__ import annotations

import configparser
from dataclasses import dataclass
from functools import lru_cache
import ntpath
import os
import posixpath
import re
import subprocess
import time

from . import sistema

_REDE = "\\\\wsl$\\"
_LOCALHOST = "\\\\wsl.localhost\\"
_NOME = re.compile(r"[\w][\w .-]{0,127}")
_INTERNAS = ("docker-desktop", "rancher-desktop", "podman-machine-")


def normal(caminho: str) -> str:
    """Unifica nomes de unidade e de rede. Só remove o prefixo longo para DOS e UNC."""
    p = caminho.replace("/", "\\")
    if p[:8].lower() == "\\\\?\\unc\\":
        p = "\\\\" + p[8:]
    elif p.startswith("\\\\?\\") and re.match(r"[a-zA-Z]:\\", p[4:]):
        p = p[4:]
    if p.lower().startswith(_LOCALHOST):
        p = _REDE + p[len(_LOCALHOST):]
    return ntpath.normpath(p)


def projeto(caminho: str) -> str:
    """A mesma unidade pode aparecer no Explorador como D: ou dentro de uma distribuição."""
    p = normal(caminho)
    if p.lower().startswith(_REDE):
        raiz, linux = ntpath.splitdrive(p)
        for distro in distribuicoes():
            if raiz.lower() == distro.raiz.lower():
                return distro.windows(linux.replace("\\", "/")) or p
    return p


def chave(caminho: str) -> str:
    """As letras da unidade e a distribuição ignoram caixa. A parte Linux distingue maiúsculas."""
    p = normal(caminho)
    if p.lower().startswith(_REDE):
        raiz, linux = ntpath.splitdrive(p)
        return raiz.lower() + linux
    return ntpath.normcase(p)


@dataclass(frozen=True)
class Distro:
    nome: str
    home: str
    montagem: str | None = "/mnt"

    @property
    def raiz(self):
        return _REDE + self.nome

    def windows(self, caminho: str) -> str | None:
        """Resolva '..' no Linux antes de decidir se o caminho aponta para uma unidade montada."""
        if not isinstance(caminho, str) or not caminho.startswith("/") or any(c in caminho for c in "\0\\:"):
            return None
        linux = posixpath.normpath("/" + caminho.lstrip("/"))
        if self.montagem:
            prefixo = self.montagem.rstrip("/") + "/"
            if linux.startswith(prefixo):
                unidade, _, resto = linux[len(prefixo):].partition("/")
                if re.fullmatch("[a-z]", unidade):
                    return unidade.upper() + ":\\" + resto.replace("/", "\\")
        return self.raiz + linux.replace("/", "\\")


def _montagem(raiz):
    """O WSL permite mudar o prefixo de /mnt/c ou desligar a montagem automática."""
    try:
        with open(ntpath.join(raiz, "etc", "wsl.conf"), encoding="utf-8-sig") as f:
            cfg = configparser.ConfigParser(interpolation=None, inline_comment_prefixes=("#", ";"))
            cfg.read_string(f.read(64 * 1024))
        if not cfg.getboolean("automount", "enabled", fallback=True):
            return None
        p = cfg.get("automount", "root", fallback="/mnt").strip().strip('"')
        if p.startswith("/"):
            return posixpath.normpath(p)
    except (OSError, configparser.Error, ValueError):
        pass
    return "/mnt"


def _consultar(*args):
    # A lista do wsl.exe costuma vir em UTF-16LE. A saída do programa Linux vem em UTF-8.
    sistema32 = ntpath.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32")
    try:
        p = subprocess.run([ntpath.join(sistema32, "wsl.exe"), *args], cwd=sistema32,
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL,
                           timeout=8, **sistema.SEM_JANELA)
        if p.returncode == 0:
            return p.stdout.decode("utf-16-le" if b"\0" in p.stdout else "utf-8").lstrip("\ufeff").strip()
    except (OSError, subprocess.SubprocessError, UnicodeError):
        pass
    return ""


@lru_cache(maxsize=1)
def _distribuicoes(periodo):
    # Não carregar perfis de shell nem listar /home. O usuário padrão de cada
    # distribuição pode ter outro nome, usar /root ou ter a home em outro lugar.
    nomes = _consultar("--list", "--quiet").splitlines()
    encontradas = []
    for nome in dict.fromkeys(s.strip() for s in nomes):
        if not _NOME.fullmatch(nome) or nome.lower().startswith(_INTERNAS) or nome.endswith("."):
            continue
        home = _consultar("--distribution", nome, "--exec", "/usr/bin/printenv", "HOME")
        if (home.startswith("/") and not any(c in home for c in "\r\n\0\\:")
                and posixpath.normpath(home) == home and home != "/"):
            encontradas.append(Distro(nome, home, _montagem(_REDE + nome)))
    return tuple(encontradas)


def distribuicoes() -> tuple[Distro, ...]:
    if not sistema.WINDOWS or os.environ.get("FIO_SEM_WSL") == "1":
        return ()
    return _distribuicoes(int(time.monotonic() // 120))
