"""Os itens de uma tarefa: as partes de um trabalho só, que você marca uma a uma, na ordem que quiser.

Valem para a tarefa que o Claude anotou (no caderno da conversa) e para a que você criou. Um item é
{id, texto, feito, fazendo} (feito e fazendo: quando você marcou, ou None) e, às vezes:
  novo      o Claude pôs depois que a tarefa já existia e você ainda não viu
  prova     a mensagem que mostrou que foi feito (quem marcou foi o Claude); nao_por: as que você recusou
  origem    a mensagem que pediu esta parte
  seu       você criou ou reescreveu: o Claude não mexe no texto
Marcar tudo não conclui a tarefa: quem conclui é você.
"""
from __future__ import annotations

import time
from typing import Optional

from .idioma import T

MAX_ITENS = 40
TAMANHO = 200
TIRADOS = 20     # os que você tirou: o Claude não os põe de volta, e o Desfazer os encontra


def limpo(v) -> str:
    return " ".join(v.split())[:TAMANHO].strip() if isinstance(v, str) else ""


def incerto(v) -> str:
    """O que o Claude disse que as mensagens não contam ("" quando ele tem certeza)."""
    t = limpo(v)
    return "" if t.lower().strip(" .") in ("null", "none", "não", "nao", "no", "false", "certo") else t


def novo(numero: int, texto: str, **mais) -> dict:
    return {"id": numero, "texto": texto, "feito": None, "fazendo": None, **{k: v for k, v in mais.items() if v}}


def da_janela(t: dict) -> list[dict]:
    """O que a janela precisa de cada item (sem as recusas, que são só do caderno)."""
    return [{k: i[k] for k in ("id", "texto", "feito", "fazendo", "novo", "prova") if k in i} for i in t.get("itens") or []]


def proximo(t: dict) -> int:
    """O próximo número livre numa tarefa que você criou (as do caderno usam a numeração dele)."""
    return max([0, *(i["id"] for i in t.get("itens") or []), *(x["item"]["id"] for x in t.get("tirados") or [])]) + 1


def em_texto(t: dict) -> str:
    """" (feito: a; b · falta: c)", para o Claude."""
    partes = [(nome, [i["texto"] for i in t.get("itens") or [] if bool(i.get("feito")) == sim])
              for nome, sim in (("feito", True), ("falta", False))]
    dito = " · ".join(f"{nome}: {'; '.join(textos)}" for nome, textos in partes if textos)
    return f" ({dito})" if dito else ""


def mudar(t: dict, op: str, dados: dict, prox: int, agora: Optional[float] = None) -> int:
    """O que você fez com os itens de t na janela. Devolve o próximo número livre; ValueError se não dá."""
    agora = agora or time.time()
    lista = [dict(i) for i in t.get("itens") or []]
    tirados = list(t.get("tirados") or [])
    i = next((i for i in lista if i["id"] == dados.get("item")), None)
    if op == "novo":
        texto = limpo(dados.get("texto"))
        if not texto:
            raise ValueError(T("Escreva o que falta fazer."))
        if len(lista) >= MAX_ITENS:
            raise ValueError(T("Cada tarefa vai até {n} itens.", n=MAX_ITENS))
        lista.append(novo(prox, texto, seu=True))
        prox += 1
    elif op == "ordem":
        ids = dados.get("ids")
        ordem = {n: pos for pos, n in enumerate(ids)} if isinstance(ids, list) else {}
        lista.sort(key=lambda i: ordem.get(i["id"], len(ordem)))   # o que chegou enquanto você arrastava fica no fim
    elif op == "visto":
        for i in lista:
            i.pop("novo", None)
    elif op == "voltar":
        x = next((x for x in tirados if x["item"]["id"] == dados.get("item")), None)
        if not x:
            raise ValueError(T("Este item já saiu da tarefa."))
        tirados.remove(x)
        lista.insert(min(x["pos"], len(lista)), x["item"])
    elif not i:
        raise ValueError(T("Este item já saiu da tarefa."))
    elif op == "marcar":
        i.pop("novo", None)
        if "feito" in dados:
            if not dados["feito"] and i.get("prova"):   # o Claude marcou e você desmarcou: aquela mensagem não conta mais
                i["nao_por"] = [*(i.get("nao_por") or []), i["prova"].get("ts")]
            i.pop("prova", None)
            i["feito"], i["fazendo"] = (agora, None) if dados["feito"] else (None, i.get("fazendo"))
        if "fazendo" in dados:
            i["fazendo"] = agora if dados["fazendo"] else None
            if dados["fazendo"]:
                i["feito"] = None
                i.pop("prova", None)
    elif op == "texto":
        texto = limpo(dados.get("texto"))
        if not texto:
            raise ValueError(T("Escreva o que falta fazer."))
        i["texto"], i["seu"] = texto, True
        i.pop("novo", None)
    elif op == "tirar":
        tirados.append({"item": i, "pos": lista.index(i), "t": agora})
        lista.remove(i)
    else:
        raise ValueError(T("Escolha o que fazer com o item."))
    t["itens"], t["tirados"] = lista, tirados[-TIRADOS:]
    return prox
