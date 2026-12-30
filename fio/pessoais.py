"""Tarefas anotadas pela pessoa. Não vão para o caderno nem para os prompts."""
from __future__ import annotations

from datetime import datetime
import re
import time
from uuid import uuid4

from .idioma import T


def _texto(valor, limite):
    return valor.strip()[:limite] if isinstance(valor, str) else ""


def _origem(o):
    if not o:
        return None
    if not isinstance(o, dict):
        raise ValueError(T("Mensagem inválida."))
    canal = _texto(o.get("channel"), 64)
    ts = _texto(o.get("ts"), 32)
    thread = _texto(o.get("thread_ts"), 32)
    if not re.fullmatch(r"[CDG][A-Z0-9]+", canal) or not all(
            re.fullmatch(r"\d+(?:\.\d+)?", s) for s in (ts, thread or ts)):
        raise ValueError(T("Não consegui identificar a mensagem."))
    return {"channel": canal, "ts": ts, "thread_ts": thread or None,
            "conv": _texto(o.get("conv"), 200), "texto": _texto(o.get("texto"), 4000),
            "de": _texto(o.get("de"), 160), "uid": _texto(o.get("uid"), 64)}


def preparar(dados, tarefas):
    chave = dados.get("key")
    anterior = tarefas.get(chave) if isinstance(chave, str) else None
    if chave and not anterior:
        raise ValueError(T("Esta tarefa já foi removida."))
    titulo = _texto(dados.get("texto"), 300)
    if not titulo:
        raise ValueError(T("Escreva um título para a tarefa."))
    prazo = dados.get("prazo") or None
    if prazo:
        try:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?", prazo):
                raise ValueError
            datetime.fromisoformat(prazo)
        except (TypeError, ValueError):
            raise ValueError(T("Confira a data e o horário do prazo.")) from None
    origem = anterior["origem"] if anterior else _origem(dados.get("origem"))
    if origem and not anterior:
        for t in tarefas.values():
            o = t.get("origem")
            if o and (o["channel"], o["ts"]) == (origem["channel"], origem["ts"]):
                raise ValueError(T("Esta mensagem já tem uma tarefa pessoal."))
    return {"key": chave or "local:" + uuid4().hex, "texto": titulo, "prazo": prazo,
            "passo": _texto(dados.get("passo"), 1000), "origem": origem,
            "criada": anterior["criada"] if anterior else time.time(),
            **{x: anterior[x] for x in ("itens", "tirados") if anterior and x in anterior}}
