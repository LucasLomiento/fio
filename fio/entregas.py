"""Confirmações entre conversas acompanhadas. Só o Fio conhece o destino real de cada E1, E2…
A leitura recebe os títulos pertinentes e devolve pares (referência, mensagem), nunca chaves do Store.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from itertools import groupby
from urllib.parse import parse_qs

from . import caderno, pendencias

MAXIMO = 24
MAX_TEXTO = 12000
_LINK = re.compile(r"https://(?:[\w-]+\.)*slack\.com/archives/([A-Z0-9]+)/p(\d{10})(\d{6})(?:\?([^\s<>|]*))?", re.I)
# Uma confirmação sem link precisa dizer o que foi entregue. A leitura decide se é o mesmo trabalho.
_GENERICA = re.compile(
    r"\b(?:j[áa]|t[áa]|est[áa]|estou|tudo|todo|isso|aqui|ali|agora|sim|ok|eu|ele|ela|fiz|feito|feita|"
    r"terminei|pront[oa]|prontinh[oa]|entregue|entreguei|mandei|enviei|finalizei|conclu[ií]|resolvi|obrigad[oa]|valeu|"
    r"aquele|aquela|esse|essa|também|hoje|ontem|all|it|this|that|is|the|just|done|finished|fixed|ready|completed|"
    r"sent|thanks|hecho|lista|listo|gracias|terminé|envié|entregué)\b", re.I)
_PENDENTE = re.compile(
    r"\b(?:n[ãa]o|quase|falta|pendente|not|almost|pending|[a-z]+n['’]t|casi|todav[ií]a|no (?:lo|he|está|hice|terminé))\b", re.I)
# Evita levar a lista de trabalho de uma pessoa a cada 'bom dia' ou pedido de atualização.
_ENTREGA = re.compile(
    r"\b(?:fiz|fizemos|feit[oa]s?|pront[oa]s?|prontinh[oa]|no ar|ok|"
    r"(?!(?:estou|vamos|obrigad[oa]|precisamos|temos|need)\b)[a-záéíóúãç]{3,}(?:ei|amos|imos|ou|ad[oa]s?|id[oa]s?|ed)|"
    r"entregues?|resolvi|subi|pus|conclu[ií]|done|all set|live|sent|ready|complete|"
    r"hecho|list[oa]|terminé|envié|entregué|ya est[áa])\b|✅", re.I)


def links(texto: str) -> list[dict]:
    """Preserva o destino mesmo quando o Slack troca a URL por um rótulo na mensagem."""
    out = []
    for m in _LINK.finditer(texto):
        canal, s, us, query = m.groups()
        raiz = parse_qs((query or "").replace("&amp;", "&")).get("thread_ts", [None])[0]
        out.append({"channel": canal, "ts": s + "." + us, "thread_ts": raiz})
    return out


def _referencias(m):
    return [(p.get("channel"), p.get("ts"), p.get("thread_ts") or p.get("ts"))
            for p in [*(m.get("partilha") or []), *links(m.get("comentario", m.get("text")) or "")]
            if isinstance(p, dict) and p.get("channel") and p.get("ts")]


def _falas(mapa, inicio):
    """Aceita também o recado logo depois do link, do mesmo autor na mesma thread."""
    anterior, refs = {}, []
    for n, m in mapa.items():
        atuais = _referencias(m)
        junto = (anterior.get("user") == m.get("user") and anterior.get("thread_ts") == m.get("thread_ts")
                 and 0 < float(m["ts"]) - float(anterior.get("ts") or 0) <= 600)
        alvo = atuais or (refs if junto else [])
        anterior, refs = m, atuais
        if n <= inicio or not m.get("user") or m.get("bot"):
            continue
        fala = m.get("comentario", m.get("text")) or ""
        dito = pendencias.texto_falado(re.sub(r"<@[A-Z0-9]+>|@\w+", " ", fala)).strip(" <>")
        if not dito or dito.endswith("?") or _PENDENTE.search(dito):
            continue
        if _ENTREGA.search(dito) and (alvo or _especifica(dito)):
            yield n, m, alvo, dito


def _especifica(txt):
    return bool(re.search(r"\w{3,}|\d+|\b[A-Z]{2}\b", _GENERICA.sub(" ", txt)))


@dataclass
class Opcao:
    chave: str
    tarefa: dict
    msg: int
    explicita: bool
    dito: str
    linha: str
    versao: tuple


def _versao(t):
    return (t["texto"], t.get("dono_id"), t.get("visto"), tuple((i["id"], i["texto"]) for i in t.get("itens") or []))


def candidatas(seguidas, k, feitos, mapa, inicio):
    """Somente outras conversas. Sem referência, só tarefas do autor, pelo id do Slack."""
    if k not in seguidas or seguidas[k].get("notas"):
        return {}
    falas = list(_falas(mapa, inicio))
    if not falas:
        return {}
    opcoes = []
    for chave, c in seguidas.items():
        if k == chave or c.get("notas"):
            continue
        canal = c.get("channel") or chave.split(":")[0]
        for t in (c.get("caderno") or {}).get("tarefas") or []:
            if t.get("status") != "aberta" or caderno.feita(chave, t, feitos):
                continue
            o = t.get("origem") or {}
            raiz = c.get("thread_ts") or o.get("thread_ts") or o.get("ts")
            desde = float(o.get("ts") or t.get("criada") or 0)
            partes = [i for i in t.get("itens") or [] if not i.get("feito")]
            if t.get("itens") and not partes:
                continue
            for n, m, refs, dito in falas:
                if not desde or float(m["ts"]) <= desde:
                    continue
                if refs:
                    if not any(ch == canal and (ts == o.get("ts") or r == raiz) for ch, ts, r in refs):
                        continue
                elif not t.get("dono_id") or t["dono_id"] != m["user"]:
                    continue
                tipo = "link ou encaminhamento" if refs else "mesmo responsável, sem link"
                onde = c.get("name") or "outra conversa"
                linha = f"#{n} ({tipo}) · {onde} · {t.get('dono')} · {t['texto']} · desde {caderno._data(desde)}"
                if partes:
                    linha += " · itens em aberto: " + " / ".join(f"{i['id']} {i['texto']}" for i in partes)
                opcoes.append(Opcao(chave, t, n, bool(refs), dito, " ".join(linha.split()), _versao(t)))
    # Em um lote longo, os links vêm antes e depois as mensagens e tarefas mais recentes.
    opcoes.sort(key=lambda x: (x.explicita, x.msg, x.tarefa.get("criada") or 0), reverse=True)
    # Não ofereça um subconjunto que faça um pedido ambíguo parecer único.
    escolhidas, limite = [], MAX_TEXTO
    for _, grupo in groupby(opcoes, key=lambda op: op.msg):
        lote = list(grupo)
        tamanho = sum(len(op.linha) for op in lote)
        if len(escolhidas) + len(lote) <= MAXIMO and tamanho <= limite:
            escolhidas.extend(lote)
            limite -= tamanho
    return {f"E{i}": x for i, x in enumerate(escolhidas, 1)}


def aplicar(seguidas, k, feitos, mapa, opcoes, respostas, agora):
    """Só conclui os pares oferecidos nesta leitura. Revalida o estado depois da espera pelo modelo."""
    if not opcoes or not isinstance(respostas, list) or k not in seguidas:
        return {}
    origem = seguidas[k]
    canal = origem.get("channel") or k.split(":")[0]
    atuais = {m["ts"]: m for m in origem.get("mensagens") or []}
    por_conversa = {}
    for x in respostas:
        if not isinstance(x, dict) or not isinstance(x.get("ref"), str):
            continue
        op = opcoes.get(x["ref"])
        if not op or type(x.get("msg")) is not int or x["msg"] != op.msg:
            continue
        m = mapa[op.msg]
        c = seguidas.get(op.chave)
        if not c or c.get("notas") or atuais.get(m["ts"]) != m:
            continue
        t = next((t for t in (c.get("caderno") or {}).get("tarefas") or [] if t is op.tarefa), None)
        if not t or t.get("status") != "aberta" or caderno.feita(op.chave, t, feitos) or _versao(t) != op.versao:
            continue
        assunto = x.get("assunto")
        if not op.explicita:
            if (t.get("dono_id") != m["user"] or not isinstance(assunto, str) or not _especifica(assunto)
                    or assunto.casefold() not in op.dito.casefold()):
                continue
            # Ex.: "enviei a fatura" com duas faturas pendentes do mesmo autor.
            palavras = caderno.palavras(_GENERICA.sub(" ", assunto))
            if palavras and sum(o.msg == op.msg and palavras <= caderno.palavras(o.tarefa["texto"])
                                for o in opcoes.values()) > 1:
                continue
        # "Feito" com link para uma thread com vários pedidos ainda é ambíguo.
        elif not _especifica(op.dito) and sum(o.msg == op.msg for o in opcoes.values()) > 1:
            continue
        ids = x.get("itens")
        if not isinstance(ids, list) or any(type(i) is not int for i in ids):
            continue
        res = por_conversa.setdefault(op.chave, {"concluidas": [], "itens_feitos": []})
        if t.get("itens"):
            for item in t["itens"]:
                if item["id"] in ids:
                    caderno.concluir(t, item, m, agora, res, canal)
        elif not ids:
            caderno.concluir(t, None, m, agora, res, canal)
    return {k: r for k, r in por_conversa.items() if r["concluidas"] or r["itens_feitos"]}
