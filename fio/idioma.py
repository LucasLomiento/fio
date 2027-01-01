"""Idioma dos textos que saem do Python: avisos, erros, a bandeja e em que língua o Claude resume.

A chave de cada texto é o próprio texto em português, como na janela (ui/js/idioma.js), e os dois leem os
mesmos dicionários: ui/idiomas/<idioma>.js. Sem tradução, aparece o português.

    T("Prazo às {hora}", hora="15:00")

Os textos do fio.log e os pedidos ao Claude ficam em português; no pedido muda só a língua da resposta.
"""
from __future__ import annotations

import datetime as dt
import json
import locale
import os
import re

from . import sistema

PASTA = os.path.join(sistema.AQUI, "ui", "idiomas")
IDIOMAS = {"pt": "português", "en": "inglês", "es": "espanhol"}
_atual = "pt"
_textos: dict[str, str] = {}
_agente = "Claude"


def definir_agente(nome: str):
    global _agente
    _agente = nome


def usar(idioma: str | None):
    global _atual, _textos
    idioma = idioma if idioma in IDIOMAS else "pt"
    if idioma != _atual:
        _atual, _textos = idioma, ({} if idioma == "pt" else ler(idioma))


def atual() -> str:
    return _atual


def nome() -> str:
    """Como o idioma se chama no pedido ao Claude."""
    return IDIOMAS[_atual]


def ler(idioma: str) -> dict[str, str]:
    """O dicionário é um .js que a janela carrega direto do disco; aqui interessa só o objeto."""
    try:
        with open(os.path.join(PASTA, idioma + ".js"), encoding="utf-8") as f:
            texto = f.read()
        return json.loads(texto[texto.index("={") + 1:texto.rindex("}") + 1])
    except (OSError, ValueError):
        return {}


def T(texto: str, **valores) -> str:
    if _textos:
        meio = texto.strip()
        dito = _textos.get(" ".join(meio.split()), meio)
        ini = texto.index(meio)
        texto = texto[:ini] + dito + texto[ini + len(meio):]
    # Só o molde. Nunca substitua nomes em mensagens, títulos e outros valores do usuário.
    if _agente != "Claude" and "Claude" in texto:
        agente = ({"pt": "modelo da API", "en": "API assistant", "es": "asistente de la API"}[_atual]
                  if _agente == "API" else _agente)
        texto = re.sub(r"\bClaude\b(?! Code)", agente, texto)
    return texto.format(**valores) if valores else texto


def da_web() -> str:
    """Para os campos de data e hora da página: dd/mm/aaaa e 24 h, com os meses no idioma escolhido."""
    return {"pt": "pt-BR", "en": "en-GB", "es": "es-ES"}[_atual]


def dia_mes(d: dt.date) -> str:
    """"22/12" em português e espanhol; "Dec 22" em inglês, como na janela."""
    return f"{'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()[d.month - 1]} {d.day}" if _atual == "en" else f"{d:%d/%m}"


def do_sistema() -> str:
    """O idioma do computador, para a primeira vez que o Fio abre. Sem um dos três, inglês. FIO_IDIOMA força um."""
    if os.environ.get("FIO_IDIOMA") in IDIOMAS:
        return os.environ["FIO_IDIOMA"]
    try:
        cod = locale.getlocale()[0] or ""
    except ValueError:
        cod = ""
    if os.name != "nt":
        cod = next((os.environ[v] for v in ("LC_ALL", "LC_MESSAGES", "LANG") if os.environ.get(v)), cod)
    cod = cod.lower()   # "pt_BR.UTF-8" no Linux, "Portuguese_Brazil" no Windows
    return next((i for i, partes in {"pt": ("pt", "portug"), "es": ("es", "spanish")}.items() if cod.startswith(partes)), "en")
