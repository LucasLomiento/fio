"""O que já foi feito e não tem mais onde morar: o trabalho que te passaram e você entregou sem acompanhar a conversa, o
pedido que você respondeu, a promessa entregue e as tarefas da conversa que você parou de acompanhar.

As tarefas concluídas das conversas acompanhadas continuam no caderno delas; a janela junta tudo em "Concluídas".
"""
from __future__ import annotations

import time

GUARDA = 60 * 86400
MAXIMO = 150


def _msg(ts, de=None, uid=None, texto="", avatar=None, thread_ts=None) -> dict:
    return {"ts": ts, "de": de, "uid": uid, "texto": (texto or "")[:400], "avatar": avatar, "thread_ts": thread_ts}


def da_oferta(x: dict) -> dict:
    """Uma conversa que te passaram (ou que você assumiu) e que você avisou que terminou (assumidas.py)."""
    f = x["feita"]
    if x["modo"] in ("voltou", "levou"):   # aqui a origem é o próprio pedido, na conversa de lá
        x = {**x, "ts": x.get("msg") or x["ts"], "nota": x.get("texto")}
    return {"key": x["key"], "tipo": x["modo"], "texto": (x.get("texto") or "")[:400], "channel": x["channel"], "thread_ts": x.get("root"),
            "conv": x.get("label") or "", "quem": x.get("quem"), "autor": x.get("autor"), "origem": _msg(x["ts"], x.get("quem"), x.get("quem_id"), x.get("nota") or "", x.get("avatar")),
            "disse": x.get("disse") or "", "feito_em": float(f["ts"]), "prova": _msg(f["ts"], texto=f.get("texto"))}


def da_resposta(x: dict, minha: dict | None) -> dict:
    """Um pedido de resposta que a varredura viu você responder."""
    ts = x.get("ultima_ts") or x.get("ts")
    return {"key": f"re:{x['key']}:{ts}", "tipo": "resposta", "texto": (x.get("texto") or "")[:400], "channel": x.get("channel"),
            "thread_ts": x.get("thread_ts"), "conv": x.get("label") or "", "quem": x.get("de"),
            "sobre": x.get("sobre"),
            "origem": _msg(ts, x.get("de"), x.get("de_id"), x.get("texto"), x.get("avatar"), x.get("thread_ts")),
            "feito_em": float(minha["ts"]) if minha else time.time(), "prova": _msg(minha["ts"], texto=minha.get("text")) if minha else None}


def marcadas(voce: list[dict], feitos: dict) -> list[dict]:
    """Os pedidos de resposta que você tirou da fila com um clique: ficam com o texto e o assunto, e não só com o nome de quem
    escreveu."""
    out = []
    for x in voce:
        quando = feitos.get(f"ok:{x.get('key')}:{x.get('ultima_ts') or x.get('ts') or ''}")
        if quando and x.get("texto"):
            out.append({**da_resposta(x, None), "feito_em": float(quando), "marcada": True})
    return out


def da_promessa(x: dict, quando: float) -> dict:
    return {"key": x["key"], "tipo": "prometi", "texto": x.get("texto") or "", "channel": x.get("channel"), "thread_ts": x.get("thread_ts"),
            "conv": x.get("label") or "", "prazo": x.get("prazo"), "origem": _msg(x.get("ts"), "Você", None, x.get("mensagem"), None, x.get("thread_ts")),
            "feito_em": quando}


def da_conversa(k: str, c: dict, feitos: dict) -> list[dict]:
    """As suas tarefas já feitas de uma conversa que você vai parar de acompanhar."""
    from . import caderno, itens
    out = []
    for t in (c.get("caderno") or {}).get("tarefas") or []:
        if t.get("dono") != "eu" or not caderno.feita(k, t, feitos):
            continue
        quando = feitos.get(caderno.chave_tarefa(k, t)) or t.get("feita_em") or time.time()
        out.append({"key": f"hist:{k}:t{t['id']}:{int(quando)}", "de": k, "tipo": "prometi" if t.get("tipo") == "prometi" else "tarefa", "texto": t["texto"],
                    "channel": c.get("channel") or k.split(":")[0], "thread_ts": c.get("thread_ts"), "conv": c.get("name") or "", "para": t.get("para"),
                    "prazo": t.get("prazo"), "origem": t.get("origem"), "prova": t.get("prova"), "itens": itens.da_janela(t), "projeto": t.get("projeto"),
                    "feito_em": float(quando)})
    return out


def juntar(guardado: dict, novas: list[dict]) -> dict | None:
    """O histórico com as novas (as que já estavam ficam como estão) e sem o que passou do prazo; None se nada mudou."""
    agora, out = time.time(), dict(guardado)
    for x in novas:
        antes = out.get(x["key"])
        if not antes or (antes.get("reaberta") and x["feito_em"] > antes["reaberta"]):
            out[x["key"]] = x
    fica = sorted((x for x in out.values() if agora - x["feito_em"] < GUARDA), key=lambda x: x["feito_em"])[-MAXIMO:]
    out = {x["key"]: x for x in fica}
    return None if out == guardado else out
