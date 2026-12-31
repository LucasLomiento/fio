"""De que projeto é cada pendência ("Por projeto", em Pendências).

O mesmo projeto aparece em threads, canais e conversas diretas diferentes. Com a tela aberta por projeto, a janela manda o
que ainda não tem resposta (o nome da conversa, o assunto e uma linha do texto) e o Claude diz de que projeto é. Cada
assunto é perguntado uma vez. O que você muda na mão vale mais, e o Claude não mexe.

assunto = "canal:thread" (ou "canal:mensagem", fora de thread), ou a chave da tarefa anotada no Fio.
guardado: assunto -> {"nome", "em", "seu"?}; nome vazio = não é de projeto nenhum.
"""
from __future__ import annotations

import time

LOTE = 60
GUARDA = 120 * 86400
MAXIMO = 800
_CAMPOS = {"onde": 80, "titulo": 120, "texto": 240}


def faltam(pedidos, guardado: dict) -> list[dict]:
    """O que a janela mandou e ainda não tem resposta, já no tamanho que vai para o Claude."""
    out, ja = [], set(guardado)
    for p in pedidos if isinstance(pedidos, list) else []:
        a = p.get("assunto") if isinstance(p, dict) else None
        if not isinstance(a, str) or not a or len(a) > 200 or a in ja:
            continue
        ja.add(a)
        out.append({"assunto": a, **{c: " ".join(str(p.get(c) or "").split())[:n] for c, n in _CAMPOS.items()}})
    return out[:LOTE]


def conhecidos(guardado: dict, das_notas: list[str]) -> list[str]:
    """Os nomes que já estão na tela: os que você escolheu primeiro, para o mesmo projeto não ganhar dois nomes."""
    seus = [x["nome"] for x in guardado.values() if x.get("seu")]
    outros = [x["nome"] for x in sorted(guardado.values(), key=lambda x: -x["em"])]
    return list(dict.fromkeys(n for n in [*seus, *das_notas, *outros] if n))[:60]


def linhas(pedidos: list[dict]) -> str:
    return "\n".join(f"I{n} · {p['onde'] or '?'} · {p['titulo'] or '-'}: {p['texto']}" for n, p in enumerate(pedidos, 1))


def respostas(pedidos: list[dict], itens) -> dict:
    """A resposta do Claude por assunto. O que ele pulou fica sem projeto: não é perguntado de novo."""
    if not isinstance(itens, list) or not itens:
        return {}
    ditos = {x.get("n"): x.get("projeto") for x in itens if isinstance(x, dict)}
    agora = time.time()
    return {p["assunto"]: {"nome": nome(ditos.get(n)), "em": agora} for n, p in enumerate(pedidos, 1)}


def nome(v) -> str:
    return " ".join(v.split()).lstrip("#").strip()[:60] if isinstance(v, str) else ""


def juntar(guardado: dict, novos: dict) -> dict:
    """Os novos não passam por cima do que você escolheu; o que é antigo demais sai."""
    agora = time.time()
    out = {**guardado, **{a: x for a, x in novos.items() if x.get("seu") or not (guardado.get(a) or {}).get("seu")}}
    fica = sorted((i for i in out.items() if agora - i[1]["em"] < GUARDA), key=lambda i: i[1]["em"])[-MAXIMO:]
    return dict(fica)
