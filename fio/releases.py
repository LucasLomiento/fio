"""Versões estáveis do Fio no GitHub. Consultar a versão nunca baixa um pacote.

A API sem login aceita 60 consultas por hora de cada rede, somando os outros programas e as outras pessoas dela.
Quando ela recusa, a versão sai das páginas públicas do site, que não têm essa cota. O pacote vem sempre do site."""
from __future__ import annotations

import hashlib
import http.client
import json
import re
import shutil
import tempfile
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from . import __version__, atualizacao, sistema
from .idioma import T

REPO = "LucasLomiento/fio"
API = f"https://api.github.com/repos/{REPO}/releases"
SITE = f"https://github.com/{REPO}/releases"
LIMITE = 256 * 1024 * 1024


class Erro(RuntimeError):
    """Mensagem que pode ser exibida na interface."""


class Limite(Erro):
    """O GitHub recusou a consulta (403 ou 429)."""


@dataclass(frozen=True)
class Pacote:
    nome: str
    tag: str
    tamanho: int
    sha256: str


class _Redirecionamento(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # O GitHub pode servir o arquivo diretamente ou redirecionar para o CDN.
        url = urlsplit(newurl)
        if url.scheme != "https" or url.netloc not in (
            "api.github.com", "github.com", "release-assets.githubusercontent.com",
            "objects.githubusercontent.com", "github-releases.githubusercontent.com",
        ):
            raise Erro(T("O GitHub redirecionou para um endereço inesperado. Tente de novo mais tarde."))
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _abrir(url: str, arquivo=False, metodo="GET"):
    req = urllib.request.Request(url, method=metodo, headers={
        "Accept": "application/vnd.github+json" if url.startswith(API) else "*/*",
        "User-Agent": f"Fio/{__version__}",
    })
    try:
        return urllib.request.build_opener(_Redirecionamento).open(req, timeout=30 if arquivo else 12)
    except urllib.error.HTTPError as e:
        e.close()
        if e.code == 404:
            if arquivo:
                raise Erro(T("O pacote saiu do GitHub. Verifique as atualizações de novo.")) from e
            raise Erro(T("Nenhuma versão publicada no GitHub por enquanto.")) from e
        if e.code in (403, 429):
            raise Limite(T("O GitHub limitou as consultas. Tente de novo mais tarde.")) from e
        raise Erro(T("O GitHub não respondeu como esperado (HTTP {code}). Tente de novo mais tarde.", code=e.code)) from e
    except (OSError, http.client.HTTPException) as e:
        raise Erro(T("Não consegui acessar o GitHub. Confira a conexão e tente de novo.")) from e


def procurar() -> dict:
    try:
        return _procurar_na_api()
    except Limite:
        return _procurar_no_site()


def _em_dia(versao: str) -> dict | None:
    if atualizacao.versao(versao) > atualizacao.atual():
        return None
    return {"estado": "em_dia", "texto": T("O Fio está atualizado ({versao}).", versao=atualizacao.texto_versao(atualizacao.atual()))}


def _nome_do_pacote(versao: str) -> str:
    return f"Fio-{versao}-setup.exe" if sistema.WINDOWS else f"fio-{versao}-linux.tar.gz"


def _nova(versao: str, pacote: Pacote) -> dict:
    return {"estado": "nova", "versao": versao, "tamanho": pacote.tamanho, "_pacote": pacote,
            "link": f"{SITE}/tag/{pacote.tag}"}


def _procurar_no_site() -> dict:
    """/latest leva à página da versão, o .sha256 publicado traz o hash, e o cabeçalho do pacote, o tamanho."""
    with _abrir(SITE + "/latest", metodo="HEAD") as resposta:
        m = re.fullmatch(re.escape(SITE) + r"/tag/(v?([0-9]{1,8}\.[0-9]{1,8}\.[0-9]{1,8}))", resposta.geturl())
    if not m:
        raise Erro(T("Não encontrei uma versão estável do Fio no GitHub."))
    tag, versao = m[1], m[2]
    em_dia = _em_dia(versao)
    if em_dia:
        return em_dia
    nome = _nome_do_pacote(versao)
    try:
        with _abrir(f"{SITE}/download/{tag}/{nome}.sha256", arquivo=True) as resposta:
            sha256 = atualizacao.ler_sha256(resposta.read(4096).decode("utf-8-sig"))
        with _abrir(f"{SITE}/download/{tag}/{nome}", arquivo=True, metodo="HEAD") as resposta:
            tamanho = int(resposta.headers.get("Content-Length") or 0)
    except (OSError, http.client.HTTPException, ValueError) as e:
        raise Erro(T("Não consegui ler a versão no GitHub. Tente de novo mais tarde.")) from e
    if not sha256 or not 0 < tamanho <= LIMITE:
        raise Erro(T("O pacote publicado tem dados inválidos."))
    return _nova(versao, Pacote(nome, tag, tamanho, sha256))


def _procurar_na_api() -> dict:
    try:
        with _abrir(API + "/latest") as resposta:
            release = json.loads(resposta.read(2 * 1024 * 1024))
    except (OSError, http.client.HTTPException, ValueError, RecursionError) as e:
        raise Erro(T("Não consegui ler a versão no GitHub. Tente de novo mais tarde.")) from e
    if not isinstance(release, dict):
        raise Erro(T("O GitHub não retornou uma versão do Fio."))
    tag = release.get("tag_name")
    if (release.get("draft") or release.get("prerelease") or not isinstance(tag, str)
            or not re.fullmatch(r"v?[0-9]{1,8}\.[0-9]{1,8}\.[0-9]{1,8}", tag)):
        raise Erro(T("Não encontrei uma versão estável do Fio no GitHub."))
    versao = tag.removeprefix("v")
    em_dia = _em_dia(versao)
    if em_dia:
        return em_dia
    nome = _nome_do_pacote(versao)
    ativos = release.get("assets")
    if not isinstance(ativos, list):
        raise Erro(T("Não consegui ler a lista de arquivos desta versão."))
    ativo = next((a for a in ativos if isinstance(a, dict) and a.get("name") == nome
                  and a.get("state") == "uploaded"), None)
    if not ativo:
        raise Erro(T("A versão {versao} ainda não tem pacote para este sistema.", versao=versao))
    tamanho = ativo.get("size")
    if type(tamanho) is not int or not 0 < tamanho <= LIMITE:
        raise Erro(T("O pacote publicado tem dados inválidos."))
    digest = re.fullmatch(r"sha256:([a-fA-F0-9]{64})", str(ativo.get("digest")))
    if not digest:
        raise Erro(T("O GitHub ainda não informou o SHA-256 do pacote {versao}.", versao=versao))
    return _nova(versao, Pacote(nome, tag, tamanho, digest[1].lower()))


def baixar(pacote: Pacote, destino: Path, progresso) -> None:
    """Baixa só o ativo oferecido, mesmo que outra versão já tenha saído."""
    h = hashlib.sha256()
    recebidos = 0
    ultimo = 0.0
    with _abrir(f"{SITE}/download/{pacote.tag}/{pacote.nome}", arquivo=True) as origem, destino.open("xb") as saida:
        while True:
            try:
                bloco = origem.read(128 * 1024)
            except (OSError, http.client.HTTPException) as e:
                raise Erro(T("O download foi interrompido. Confira a conexão e tente de novo.")) from e
            if not bloco:
                break
            recebidos += len(bloco)
            if recebidos > pacote.tamanho:
                raise Erro(T("O download ultrapassou o tamanho publicado. Nada foi instalado."))
            saida.write(bloco)
            h.update(bloco)
            percentual = 100 * recebidos // pacote.tamanho
            agora = time.monotonic()
            if agora - ultimo >= 0.15 or percentual == 100:
                progresso(percentual)
                ultimo = agora
    if recebidos != pacote.tamanho:
        raise Erro(T("O download ficou incompleto. Tente de novo."))
    if h.hexdigest() != pacote.sha256:
        raise Erro(T("O SHA-256 do download não confere com o do GitHub. Nada foi instalado."))


def instalar(oferta: dict, progresso) -> str | None:
    """O Windows precisa do instalador até o Fio sair. O Linux já pode preparar a nova cópia."""
    pacote = oferta["_pacote"]
    pasta = Path(tempfile.mkdtemp(prefix="fio-atualizacao-"))
    arquivo = pasta / pacote.nome
    entregue = False
    try:
        baixar(pacote, arquivo, progresso)
        progresso(None)
        if sistema.WINDOWS:
            atualizacao.instalar_quando_fechar(str(arquivo), pacote.sha256, temporario=True)
            entregue = True
            return None
        from . import atualizacao_linux
        return atualizacao_linux.instalar(arquivo, oferta["versao"])
    finally:
        if not entregue:
            shutil.rmtree(pasta, ignore_errors=True)
