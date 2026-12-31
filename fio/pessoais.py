"""Tarefas anotadas pela pessoa. Não vão para o caderno nem para os prompts."""
from __future__ import annotations

from datetime import datetime
import re
import time
from uuid import uuid4

from . import itens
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


def campos(dados):
    """O que você escreveu no editor, conferido. Vale também para a tarefa que o Claude anotou de uma conversa."""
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
    return {"texto": titulo, "prazo": prazo, "passo": _texto(dados.get("passo"), 1000)}


def preparar(dados, tarefas):
    chave = dados.get("key")
    anterior = tarefas.get(chave) if isinstance(chave, str) else None
    if chave and not anterior:
        raise ValueError(T("Esta tarefa já foi removida."))
    escrito = campos(dados)
    origem = anterior["origem"] if anterior else _origem(dados.get("origem"))
    if origem and not anterior:
        for t in tarefas.values():
            o = t.get("origem")
            if o and (o["channel"], o["ts"]) == (origem["channel"], origem["ts"]):
                raise ValueError(T("Esta mensagem já tem uma tarefa pessoal."))
    ficam = ("itens", "tirados", "resumo", "oferta") + (("incerto",) if anterior and anterior["texto"] == escrito["texto"] else ())
    return {"key": chave or "local:" + uuid4().hex, **escrito, "origem": origem,
            "criada": anterior["criada"] if anterior else time.time(),
            **{x: anterior[x] for x in ficam if anterior and x in anterior}}


def _prazo(v):
    return v if isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?", v) else None


def da_oferta(x, texto, contexto, tarefas):
    """"Criar tarefa" num cartão de "Parece que você assumiu": só a tarefa, sem acompanhar a conversa. Sem o resumo do Claude
    ela nasce `crua`, com a mensagem no lugar do título, e completar() troca quando ele chegar."""
    origem = _origem({"channel": x["channel"], "ts": x.get("msg") or x["ts"], "thread_ts": x.get("root"), "conv": x.get("label"),
                      "texto": x.get("texto"), "de": x.get("autor") or x.get("quem"), "uid": None if x.get("autor") else x.get("quem_id")})
    if any(o and (o["channel"], o["ts"]) == (origem["channel"], origem["ts"]) for o in (t.get("origem") for t in tarefas.values())):
        raise ValueError(T("Esta mensagem já tem uma tarefa pessoal."))
    t = {"key": "local:" + x["key"], "texto": _texto(texto, 300) or _texto(x.get("texto"), 140) or T("Mensagem encaminhada"),
         "prazo": _prazo((x.get("resposta") or {}).get("prazo")), "passo": "", "origem": origem, "criada": time.time(), "oferta": x["key"], "crua": True}
    return completar(t, contexto) if (contexto or {}).get("resumo") else t


def completar(t, contexto):
    """O que o Claude contou da conversa entra na tarefa, sem mexer no que você já mudou nela."""
    t = {**t, "resumo": _texto(contexto.get("resumo"), 1500)}
    if t.pop("crua", None):   # editar a tarefa tira a marca: o título e o prazo são seus
        t.update(texto=_texto(contexto.get("titulo"), 300) or t["texto"], prazo=_prazo(contexto.get("prazo")) or t["prazo"])
        if itens.incerto(contexto.get("incerto")):
            t["incerto"] = itens.incerto(contexto["incerto"])
    if not t.get("itens"):
        partes = [p for p in map(itens.limpo, contexto.get("itens") or []) if p][:12]
        if len(partes) > 1:
            t["itens"] = [itens.novo(n, p) for n, p in enumerate(partes, 1)]
    return t


def do_caderno(k, c, t):
    """Uma tarefa sua de uma conversa que o Claude vai deixar de acompanhar."""
    o = t.get("origem") or {}
    canal = c.get("channel") or k.split(":")[0]
    ts = o.get("ts") or c.get("thread_ts")
    return {"key": "local:" + uuid4().hex, "texto": t["texto"], "prazo": _prazo(t.get("prazo")), "passo": t.get("passo") or "", "criada": time.time(),
            "origem": _origem({"channel": canal, "ts": ts, "thread_ts": c.get("thread_ts") or o.get("thread_ts"), "conv": c.get("name"),
                               "texto": o.get("texto"), "de": o.get("de"), "uid": o.get("uid")}) if ts else None,
            "resumo": (c.get("analise") or {}).get("resumo") or "",
            **{x: t[x] for x in ("itens", "tirados", "incerto") if t.get(x)}}
