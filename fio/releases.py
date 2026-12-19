"""Versões estáveis do Fio no GitHub. Consultar a versão nunca baixa um pacote."""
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

REPO = "LucasLomiento/fio"
API = f"https://api.github.com/repos/{REPO}/releases"
LIMITE = 256 * 1024 * 1024


class Erro(RuntimeError):
    """Mensagem que pode ser exibida na interface."""


@dataclass(frozen=True)
class Pacote:
    nome: str
    id: int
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
            raise Erro("O GitHub redirecionou para um endereço inesperado. Tente de novo mais tarde.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _abrir(caminho: str, arquivo=False):
    req = urllib.request.Request(API + caminho, headers={
        "Accept": "application/octet-stream" if arquivo else "application/vnd.github+json",
        "User-Agent": f"Fio/{__version__}",
    })
    try:
        return urllib.request.build_opener(_Redirecionamento).open(req, timeout=30 if arquivo else 12)
    except urllib.error.HTTPError as e:
        e.close()
        if e.code == 404:
            if arquivo:
                raise Erro("O pacote saiu do GitHub. Verifique as atualizações de novo.") from e
            raise Erro("Nenhuma versão publicada no GitHub por enquanto.") from e
        if e.code in (403, 429):
            raise Erro("O GitHub limitou as consultas. Tente de novo mais tarde.") from e
        raise Erro(f"O GitHub não respondeu como esperado (HTTP {e.code}). Tente de novo mais tarde.") from e
    except (OSError, http.client.HTTPException) as e:
        raise Erro("Não consegui acessar o GitHub. Confira a conexão e tente de novo.") from e


def procurar() -> dict:
    try:
        with _abrir("/latest") as resposta:
            release = json.loads(resposta.read(2 * 1024 * 1024))
    except (OSError, http.client.HTTPException, ValueError, RecursionError) as e:
        raise Erro("Não consegui ler a versão no GitHub. Tente de novo mais tarde.") from e
    if not isinstance(release, dict):
        raise Erro("O GitHub não retornou uma versão do Fio.")
    tag = release.get("tag_name")
    if (release.get("draft") or release.get("prerelease") or not isinstance(tag, str)
            or not re.fullmatch(r"v?[0-9]{1,8}\.[0-9]{1,8}\.[0-9]{1,8}", tag)):
        raise Erro("Não encontrei uma versão estável do Fio no GitHub.")
    versao = tag.removeprefix("v")
    if atualizacao.versao(versao) <= atualizacao.atual():
        return {"estado": "em_dia", "texto": f"O Fio está atualizado ({atualizacao.texto_versao(atualizacao.atual())})."}

    nome = f"Fio-{versao}-setup.exe" if sistema.WINDOWS else f"fio-{versao}-linux.tar.gz"
    ativos = release.get("assets")
    if not isinstance(ativos, list):
        raise Erro("Não consegui ler a lista de arquivos desta versão.")
    ativo = next((a for a in ativos if isinstance(a, dict) and a.get("name") == nome
                  and a.get("state") == "uploaded"), None)
    if not ativo:
        raise Erro(f"A versão {versao} ainda não tem pacote para este sistema.")
    tamanho, identificador = ativo.get("size"), ativo.get("id")
    if (type(tamanho) is not int or not 0 < tamanho <= LIMITE
            or type(identificador) is not int or identificador <= 0):
        raise Erro("O pacote publicado tem dados inválidos.")
    digest = re.fullmatch(r"sha256:([a-fA-F0-9]{64})", str(ativo.get("digest")))
    if not digest:
        raise Erro(f"O GitHub ainda não informou o SHA-256 do pacote {versao}.")
    pacote = Pacote(nome, identificador, tamanho, digest[1].lower())
    return {"estado": "nova", "versao": versao, "tamanho": tamanho, "_pacote": pacote,
            "link": f"https://github.com/{REPO}/releases/tag/{tag}"}


def baixar(pacote: Pacote, destino: Path, progresso) -> None:
    """Baixa só o ativo oferecido, mesmo que outra versão já tenha saído."""
    h = hashlib.sha256()
    recebidos = 0
    ultimo = 0.0
    with _abrir(f"/assets/{pacote.id}", arquivo=True) as origem, destino.open("xb") as saida:
        while True:
            try:
                bloco = origem.read(128 * 1024)
            except (OSError, http.client.HTTPException) as e:
                raise Erro("O download foi interrompido. Confira a conexão e tente de novo.") from e
            if not bloco:
                break
            recebidos += len(bloco)
            if recebidos > pacote.tamanho:
                raise Erro("O download ultrapassou o tamanho publicado. Nada foi instalado.")
            saida.write(bloco)
            h.update(bloco)
            percentual = 100 * recebidos // pacote.tamanho
            agora = time.monotonic()
            if agora - ultimo >= 0.15 or percentual == 100:
                progresso(percentual)
                ultimo = agora
    if recebidos != pacote.tamanho:
        raise Erro("O download ficou incompleto. Tente de novo.")
    if h.hexdigest() != pacote.sha256:
        raise Erro("O SHA-256 do download não confere com o do GitHub. Nada foi instalado.")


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
