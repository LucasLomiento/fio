"""O trabalho que chegou a você sem marcação: alguém encaminhou uma conversa em que foi marcado ("resolve isso aí?"),
falou de outra mensagem daquele canal ("olhou a última lá, sem o q3?"), você disse que ia fazer ("deixa comigo") numa
conversa que o Fio não acompanha, levou um pedido a um colega ("isso vai ficar pra quinta"), ou pediram mais uma
coisa numa thread em que você já tinha terminado. O que você já avisou que terminou vai para o histórico (historico.py),
sem perguntar.

Aqui não há Claude nem certeza: o Fio só oferece acompanhar, e quem decide é você. O que ele olha: as diretas e os
grupos com movimento nos últimos dois dias (uma leitura por mudança, dentro do orçamento da varredura) e as suas
próprias mensagens, que a varredura já tem.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Callable, Optional

from .pendencias import _FIM_CONFIRMA, _NEGA, _PEDE, _f, prazo_de, sem_citacao, texto_falado

REGRAS = 4         # mudou o que nas_mensagens() enxerga: as diretas já lidas são relidas uma vez
JANELA = 2 * 86400
RELER = 300        # a mesma direta, movimentada: no máximo uma leitura nossa a cada 5 min
PERTO = 2 * 3600   # o "sim" responde ao que veio até duas horas antes
MAXIMO = 5
PRONTA = 7 * 86400   # por quanto tempo a thread que você deu por terminada ainda é olhada, atrás de pedido novo
THREADS = 8

_FAZENDO = (r"fazendo|resolvendo|mexendo|trabalhando|cuidando|migrando|ajustando|arrumando|corrigindo|terminando|revisando|"
            r"atualizando|nisso|nessa|vendo isso")
_FAZER = r"fazer|resolver|cuidar|pegar|assumir|ajustar|arrumar|corrigir|migrar|mexer|atualizar|revisar|ver isso"
_ASSUMO = re.compile(
    r"\b(?:deixa? (?:isso )?comigo|pode deixar|fica comigo|(?:isso|essa?) [ée] comigo|eu assumo|assumo (?:isso|ess[ae]|eu)|"
    r"eu (?:fa[çc]o|resolvo|cuido|pego|ajusto|migro|arrumo|vejo isso)|(?:t[ôo]|estou) (?:j[áa] )?(?:" + _FAZENDO + r")|"
    r"vou (?:j[áa] )?(?:" + _FAZER + r")|"
    r"i'?m on it|i got (?:this|it)|i'?ll (?:do|take|handle|fix|work on|get on|look into) (?:it|this|that|these|those)|"
    r"i can take (?:it|this|that)|(?:i'?m )?working on (?:it|this|that)|leave (?:it|this) (?:to|with) me|will do|"
    r"me encargo|yo (?:lo|la) hago|lo hago yo|d[ée]jamelo|estoy en (?:eso|ello))\b|^\s*on it\b", re.I)
_SIM = re.compile(r"^(?:sim+|ss+|claro|ok+|okay|blz|beleza|bora|fechado|pode ser|certo|show|combinado|vou|fa[çc]o|consigo|yes|"
                  r"yep|yeah|sure|of course|no problem|got it|s[íi]|dale|vale)(?:[\s,]+(?:mano|cara|sim|claro|consigo|vou|thing))?[\s!.,👍]*$", re.I)
_PRONTO = (r"(?:feito|feita|pront[oa]s?|prontinho|resolvid[oa]s?|ajustad[oa]s?|corrigid[oa]s?|migrad[oa]s?|enviei|mandei|"
           r"subi|publiquei|terminei|resolvi|fiz|done|fixed|all set|finished|hecho|listo)\b")
_FEITO = re.compile(r"\b" + _PRONTO, re.I)
# "é o que você já tinha migrado", "have you fixed it": fala do que outra pessoa fez
_FEITO_POR_OUTRO = re.compile(r"\b(?:voc[êe]s?|vcs?|tu|you|el[ea]s?|they)\b[^.,;:!?\n]{0,30}\b" + _PRONTO, re.I)
# "resolve isso aí?", "faz pra mim": quem pede no imperativo, além do "consegue…?" e do "could you…?"
_MANDA = re.compile(r"\b(?:resolve|faz|manda|envia|sobe|olha(?! (?:que|s[óo]|a[íi]|como))|d[áa] uma olhada|revisa|confere|ajusta|corrige|migra|arruma|termina|"
                    r"atualiza|coloca|cria|responde|testa|publica|pega|cuida|toca|assume|puedes|podr[íi]as)\b", re.I)
# "viu o último ali?", "tem mais um lá na thread": fala de uma mensagem que está em outra conversa
_APONTA = re.compile(r"\b(?:ali|l[áa]|a[íi] em cima|[úu]ltim[oa]|n[ao] (?:thread|canal|conversa|mensagem)|that (?:one|thread|message)|"
                     r"(?:last|latest) (?:one|message)|in the (?:thread|channel)|all[íi]|all[áa]|en el (?:hilo|canal))\b", re.I)
_CHAMA_ATENCAO = re.compile(r"\b(?:viu|vê|v[êe] (?:l[áa]|ali)|d[áa] uma olhada|did you see|have you seen|viste)\b|\?", re.I)
# "essa parte fica pra quinta", "a gente entrega na segunda": fala de quando vão fazer, sem pedir a ninguém
_COMBINA = re.compile(r"\b(?:(?:vai |v[ãa]o )?ficar? (?:pra|para|p)|deix(?:ar?|o|ei) (?:isso |ess[ae] |pra |para )|a gente|n[óo]s|vamos|"
                      r"we|we'?ll|let'?s|nosotros|lo dejamos)\b", re.I)
_PELA_EQUIPE = re.compile(r"\b(?:we|we'?ll|we'?re|our team|a gente|n[óo]s|vamos|nosotros|(?:entreg|mand|envi|termin|sub|public|resolv|faz)[aei]mos)\b", re.I)
_ULTIMA = re.compile(r"\b(?:[úu]ltim[oa]|last|latest)\b", re.I)
_VAZIAS = set("viu esse essa isso aquele aquela ultimo ultima thread canal mensagem conversa pode consegue fazer resolve olha para pelo pela "
              "ainda tambem agora depois aqui tinha estava falou pediu coisa last latest that this there thread channel message could please "
              "with have from just seen viste hilo canal mensaje".split())
_MARCA = re.compile(r"<[@#!][^>]*>")


def _dito(m: dict) -> str:
    """O que a pessoa escreveu, sem a mensagem que ela encaminhou, a citação e o nome de quem ela marcou."""
    return texto_falado(sem_citacao(_MARCA.sub("", m.get("raw") or "") if m.get("partilha") else m.get("text") or "")).replace("’", "'").strip()


def _pede(txt: str) -> bool:
    return bool(_PEDE.search(txt) or _MANDA.search(txt))


def pede_algo(txt: Optional[str]) -> bool:
    txt = texto_falado(txt)
    return "?" in txt or _pede(txt)


def _assume(txt: str) -> bool:
    return bool(_ASSUMO.search(txt)) and not _NEGA.search(txt) and not (txt.endswith("?") and not _FIM_CONFIRMA.search(txt))


def _feito(txt: str) -> bool:
    return bool(_FEITO.search(_FEITO_POR_OUTRO.sub("", txt))) and not _NEGA.search(txt) and not _FIM_CONFIRMA.sub("", txt).strip().endswith("?") \
        and not re.search(r"\b(?:n[ãa]o|not|falta|ainda|quando|assim que|when|once|after)\b", txt, re.I)


def nas_mensagens(msgs: list[dict], canal: str, grupo: bool, me: str, desde: float) -> list[dict]:
    """O que uma direta (ou grupo) mostra, da mais antiga para a mais nova. Num grupo a conversa encaminhada só conta se
    marcaram você ou se foi você quem respondeu que faz."""
    msgs = [m for m in msgs if not m.get("bot") and _f(m.get("ts")) >= desde]
    out: list[dict] = []
    ultima, recados = None, set()   # a última conversa encaminhada aqui; o que foi dito junto com ela
    for n, m in enumerate(msgs):
        dito = _dito(m)
        de = {"quem": m.get("userName"), "quem_id": m.get("user"), "avatar": m.get("avatar")}
        if not m.get("eu"):
            if not m.get("partilha") and ultima and m["ts"] not in recados and _APONTA.search(dito) and (_CHAMA_ATENCAO.search(dito) or _pede(dito)):
                # qual é a mensagem, procurar() descobre lendo o canal
                out.append({"modo": "apontou", "channel": ultima[0], "root": None, "perto": ultima[1], "ts": m["ts"], "direta": canal, "texto": "", **de,
                            "nota": dito[:300], "disse": "", "label": None, "talvez": grupo and not m.get("mencionaMe")})
            # o recado vem junto, ou logo em seguida ("resolve isso aí?")
            recado = [dito] + [_dito(x) for x in _seguidas(msgs, n, 600)]
            nota = " ".join(x for x in recado if x)
            for p in m.get("partilha") or []:
                marcou = p.get("raw") or ""
                if p.get("channel") != canal:
                    ultima = (p["channel"], p.get("thread_ts") or p["ts"])
                    recados |= {x["ts"] for x in _seguidas(msgs, n, 600)}
                if p.get("user") == me or f"<@{me}>" in marcou or p.get("channel") == canal:
                    continue   # é sua, já marca você (está em Responder) ou é desta mesma conversa
                if f"<@{m.get('user')}>" not in marcou and not _pede(nota):
                    continue   # só mostrou uma mensagem
                out.append({"modo": "passou", "channel": p["channel"], "root": p.get("thread_ts") or p["ts"], "ts": m["ts"], "msg": p["ts"], "direta": canal,
                            "texto": p.get("text") or "", "autor": p.get("de"), **de, "nota": nota[:300], "disse": "", "label": p.get("label"), "talvez": grupo and not m.get("mencionaMe")})
            continue
        for p in m.get("partilha") or []:
            x = _levada(msgs, n, p, canal, me)
            if x:
                out.append(x)
        antes = _antes(msgs, n)
        passadas = [x for x in out if x["modo"] != "assumiu" and any(a["ts"] == x["ts"] for a in antes)]
        if _feito(dito):
            aberto = next((x for x in reversed(out) if not x.get("feita")), None)
            if aberto:
                aberto.update(feita={"ts": m["ts"], "texto": dito[:200]}, talvez=False)
            continue
        if _NEGA.search(dito):
            out = [x for x in out if x not in passadas]
            continue
        pedidos = [a for a in antes if _pede(_dito(a))]
        assumi = _assume(dito)
        if passadas:
            if assumi or _SIM.match(dito):
                for x in passadas:
                    x.update(disse=dito[:200], talvez=False)
        elif antes and (assumi or (_SIM.match(dito) and pedidos)):
            a = (pedidos or antes)[-1]
            out = [x for x in out if x["modo"] != "assumiu" or x.get("feita")]   # a direta inteira é um destino só: vale o mais novo
            out.append({"modo": "assumiu", "channel": canal, "root": None, "ts": m["ts"], "texto": _dito(a)[:300], "quem": a.get("userName"),
                        "quem_id": a.get("user"), "avatar": a.get("avatar"), "nota": "", "disse": dito[:200], "label": None, "talvez": False})
    return [x for x in out if not x.pop("talvez")]


def _levada(msgs: list[dict], n: int, p: dict, canal: str, me: str) -> Optional[dict]:
    """Você mostrou a um colega um pedido de outra conversa ("essa parte fica pra quinta"). Não conta quando você
    pede que ele faça, quando ele diz que faz, ou quando já está pronto."""
    if p.get("channel") == canal or p.get("user") == me:
        return None
    falas = [t for t in [_dito(msgs[n])] + [_dito(x) for x in _seguidas(msgs, n, 600)] if t]
    dele = [x for x in msgs[n + 1:] if not x.get("eu") and _f(x["ts"]) - _f(msgs[n]["ts"]) <= PERTO][:4]
    combina = any(_assume(t) or _COMBINA.search(t) for t in falas)
    if any(_feito(t) for t in falas) or (not combina and any(_pede(t) for t in falas)) or any(_assume(_dito(x)) for x in dele):
        return None
    return {"modo": "levou", "channel": p["channel"], "root": p.get("thread_ts") or p["ts"], "ts": msgs[n]["ts"], "nota_ts": msgs[n]["ts"], "direta": canal,
            "msg": p["ts"], "texto": p.get("text") or "",
            "quem": p.get("de"), "quem_id": p.get("user"), "avatar": None, "com": next((x.get("userName") for x in msgs if not x.get("eu")), None),
            "nota": " ".join(falas)[:300], "disse": "", "resposta": {"quem": dele[0].get("userName"), "ts": dele[0]["ts"], "direta": canal, "texto": " ".join(_dito(x) for x in dele)[:300]} if dele else None,
            "label": p.get("label"), "talvez": False, "pedido": pede_algo(_MARCA.sub("", p.get("raw") or p.get("text") or "")),
            "sinal": combina or any(prazo_de(t, _f(msgs[n]["ts"]))[0] for t in falas)}


def _seguidas(msgs: list[dict], n: int, ate: float) -> list[dict]:
    """As mensagens da mesma pessoa logo depois da n, sem outra pessoa nem outra conversa encaminhada no meio."""
    out = []
    for x in msgs[n + 1:n + 4]:
        if x.get("user") != msgs[n].get("user") or x.get("partilha") or _f(x["ts"]) - _f(msgs[n]["ts"]) > ate:
            break
        out.append(x)
    return out


def _antes(msgs: list[dict], n: int) -> list[dict]:
    """O que disseram a você logo antes da sua mensagem n: até quatro mensagens, desde a sua anterior."""
    out: list[dict] = []
    for x in reversed(msgs[max(0, n - 4):n]):
        if x.get("eu") or _f(msgs[n]["ts"]) - _f(x["ts"]) > PERTO:
            break
        out.insert(0, x)
    return out


def _raras(txt: str) -> set[str]:
    """As palavras que dizem de que mensagem se fala: "q3", "logo", "planilha"."""
    sem = "".join(c for c in unicodedata.normalize("NFD", txt.lower()) if not unicodedata.combining(c))
    return {p for p in re.findall(r"[a-z0-9]+", sem) if p not in _VAZIAS and (len(p) >= 4 or (len(p) >= 2 and re.search(r"\d", p)))}


def _apontada(v, x: dict) -> Optional[dict]:
    """A mensagem de que falaram ("olhou a última lá, sem o q3?"): no canal da última conversa encaminhada ou dentro dela, a que
    tem as mesmas palavras; sem palavra em comum, só "o último" que pede algo. Lê uma vez e guarda o que achou."""
    ck = f"as:ap:{x['channel']}:{x['ts']}"
    if ck not in v.cache:
        if not v._pode():
            return None
        lidas = [v.ler(x["channel"], None, f"{_f(x['ts']) - 86400:.6f}", 60)]
        if lidas[0] is None:
            return None
        lidas.append(v.ler(x["channel"], x["perto"], None, 80) if v._pode() else None)
        antes = {m["ts"]: m for l in lidas for m in l or [] if _f(x["ts"]) - 86400 <= _f(m["ts"]) < _f(x["ts"])}
        cand = sorted((m for m in antes.values() if not m.get("eu") and not m.get("bot") and m.get("user") != x["quem_id"]), key=lambda m: _f(m["ts"]))
        palavras = _raras(x["nota"])
        nota = lambda m: len(palavras & _raras(m.get("text") or ""))
        melhor = max(cand, key=lambda m: (nota(m), _f(m["ts"])), default=None)
        if melhor and not nota(melhor) and not (_ULTIMA.search(x["nota"]) and _pede(_dito(melhor))):
            melhor = None
        v.cache[ck] = {"checked": v.agora, "achou": melhor and {"root": melhor.get("thread_ts") or melhor["ts"], "msg": melhor["ts"], "autor": melhor.get("userName"), "texto": (melhor.get("text") or "")[:600]}}
    return v.cache[ck]["achou"]


def procurar(v, recentes: list[dict], minhas: list[dict], seguidas, feitos: dict, promessas: list[dict],
             nome: Callable[[str], Optional[str]] = lambda ch: None, historico: Optional[dict] = None) -> tuple[list[dict], list[dict]]:
    """v: a Varredura desta vez (o cache, o orçamento e o que ela já leu). Devolve as ofertas, da mais nova para a mais antiga,
    e o que você já avisou que terminou, com `feita: {ts, texto}`."""
    agora, desde, achadas = v.agora, v.agora - JANELA, []
    for r in sorted(recentes, key=lambda r: -_f(r.get("latest"))):
        ch = r.get("id")
        if r.get("tipo") not in ("dm", "grupo") or r.get("app") or _f(r.get("latest")) < desde or ch in seguidas or r.get("user") == v.me:
            continue
        ck, msgs = f"as:{ch}", v.lidas_dm.get(ch)
        c = v.cache.get(ck)
        if c and c.get("regras") != REGRAS:
            c = None
        if msgs is None and (not c or (c.get("latest") != r["latest"] and agora - c.get("checked", 0) > RELER)) and v._pode():
            msgs = v.ler(ch, None, f"{desde:.6f}", 40)
        if msgs is not None:
            c = v.cache[ck] = {"latest": r["latest"], "checked": agora, "regras": REGRAS, "itens": nas_mensagens(msgs, ch, r["tipo"] == "grupo", v.me, desde)}
        achadas += [{**x, "label": x.get("label") or (r.get("label") if x["channel"] == ch else None)} for x in (c or {}).get("itens") or []]
    achadas += _nas_threads(v, minhas, seguidas, feitos, promessas, desde) + _depois_de_pronto(v, minhas, seguidas, historico or {})
    trabalhei = {(m["channel"], m.get("thread_ts")) for m in minhas}
    recusei: dict = {}   # o "Não" vale para a thread, com tudo o que já estava lá
    for k, t in feitos.items():
        if k.startswith("as:"):
            alvo = tuple(k.split(":")[1:3])
            recusei[alvo] = max(recusei.get(alvo, 0), _f(t))

    por_alvo: dict = {}
    for x in sorted(achadas, key=lambda x: (x["modo"] != "assumiu", _f(x["ts"]))):   # quem passou diz mais do que o seu "vou fazer"
        if _f(x["ts"]) < desde or x["channel"] in seguidas:
            continue
        # o que você só mostrou a um colega: precisa ser um pedido e você falar de fazer, ou ser uma thread em que você já trabalha
        if x["modo"] == "levou" and (x["channel"], x["root"]) not in trabalhei and not (x["pedido"] and x["sinal"]):
            continue
        if x["modo"] == "apontou":
            achou = _apontada(v, x)
            if not achou:
                continue
            x = {**x, **achou}
        ch, root = x["channel"], x["root"]
        x["key"] = f"as:{ch}:{root or ''}:{x['ts']}"
        if x["key"] in feitos or f"{ch}:{root}" in seguidas or (root and _f(x["ts"]) <= recusei.get((ch, root), 0)):
            continue
        # você avisou lá que está pronto, depois que te passaram
        prontas = [m for m in minhas if root and m["channel"] == ch and root in (m.get("thread_ts"), m["ts"]) and _f(m["ts"]) > _f(x["ts"])
                   and _feito(texto_falado(m.get("text")))]
        if prontas:
            m = min(prontas, key=lambda m: _f(m["ts"]))
            x["feita"] = {"ts": m["ts"], "texto": texto_falado(m.get("text")).strip()[:200]}
        reaberta = ((historico or {}).get(x["key"]) or {}).get("reaberta") or 0
        if x.get("feita") and _f(x["feita"]["ts"]) <= reaberta:
            x = {c: y for c, y in x.items() if c != "feita"}   # você disse que não acabou
        alvo = (ch, root, (x.get("feita") or {}).get("ts"))
        por_alvo[alvo] = _juntas(por_alvo.get(alvo), x)
    abertas = sorted((x for x in por_alvo.values() if not x.get("feita")), key=lambda x: -_f(x["ts"]))[:MAXIMO]
    prontas = [x for x in por_alvo.values() if x.get("feita")]
    rotulos = {r["id"]: r.get("label") for r in recentes}
    for x in abertas + [x for x in prontas if x["key"] not in (historico or {})]:
        x["label"] = x.get("label") or rotulos.get(x["channel"]) or nome(x["channel"]) or ""
    return abertas, prontas


def _juntas(a: Optional[dict], b: dict) -> dict:
    """Duas ofertas da mesma thread: fica a mais nova. O pedido novo que você também levou a um colega é uma só, com o que os
    dois disseram."""
    par = {x["modo"]: x for x in (a, b) if x}
    if set(par) != {"voltou", "levou"}:
        return b
    v, l = par["voltou"], par["levou"]
    return {**v, "com": l["com"], "nota": l["nota"], "nota_ts": l.get("nota_ts"), "direta": l.get("direta"), "resposta": v.get("resposta") or l["resposta"]}


def _depois_de_pronto(v, minhas, seguidas, historico: dict) -> list[dict]:
    """Pediram mais uma coisa numa thread em que você já tinha avisado que terminou. Sem marcar você, isso não chega em
    Responder. Lê cada thread dessas de tempos em tempos: a cada 10 min no primeiro dia, depois a cada hora."""
    prontas: dict = {}
    for m in minhas:
        root, txt = m.get("thread_ts"), texto_falado(sem_citacao(m.get("text") or "")).replace("’", "'").strip()
        if m.get("tipo") == "canal" and root and _feito(txt):
            prontas.setdefault((m["channel"], root), []).append((_f(m["ts"]), txt))
    for h in historico.values():
        # Uma confirmação em outra conversa não foi algo que você disse nesta thread.
        if (h.get("thread_ts") and h.get("tipo") != "resposta" and not str(h.get("channel")).startswith("D")
                and not (h.get("prova") or {}).get("channel")):
            prontas.setdefault((h["channel"], h["thread_ts"]), []).append((_f(h.get("feito_em")), (h.get("prova") or {}).get("texto") or ""))
    recentes = sorted(((max(l), alvo) for alvo, l in prontas.items()), reverse=True)
    out = []
    for (quando, disse), (ch, root) in [x for x in recentes if v.agora - x[0][0] < PRONTA][:THREADS]:
        if ch in seguidas or f"{ch}:{root}" in seguidas:
            continue
        ck = f"vo:{ch}:{root}"
        c = v.cache.get(ck)
        if (not c or c.get("quando") != quando or v.agora - c.get("checked", 0) > (600 if v.agora - quando < 86400 else 3600)) and v._pode():
            msgs = v.ler(ch, root, None, 80)
            if msgs is not None:
                c = v.cache[ck] = {"checked": v.agora, "quando": quando, "item": _novidade(msgs, quando)}
        if (c or {}).get("item"):
            out.append({"modo": "voltou", "channel": ch, "root": root, "nota": "", "disse": disse[:200], "disse_ts": f"{quando:.6f}", "com": None,
                        "label": next((m.get("label") for m in minhas if m["channel"] == ch and m.get("label")), None), **c["item"]})
    return out


def _novidade(msgs: list[dict], quando: float) -> Optional[dict]:
    """O pedido que veio depois do seu "pronto", e o que um colega já respondeu por vocês ("we'll send it on Thursday")."""
    quando = max([quando] + [_f(m["ts"]) for m in msgs if m.get("eu")])
    depois = [(m, _dito(m)) for m in msgs if not m.get("eu") and not m.get("bot") and _f(m["ts"]) > quando]
    if any(m.get("mencionaMe") for m, _ in depois):
        return None   # marcaram você: está em Responder
    prometeu = next((n for n, (m, t) in enumerate(depois) if n and _PELA_EQUIPE.search(t) and prazo_de(t, _f(m["ts"]))[0]), None)
    n = next((n for n, (_, t) in enumerate(depois) if pede_algo(t) and n != prometeu), None)
    if n is None or (prometeu is not None and n > prometeu):
        n = None if prometeu is None else prometeu - 1
    if n is None:
        return None
    m, texto = depois[n]
    resto = [(x, t) for x, t in depois[n + 1:] if x.get("user") != m.get("user")]
    if any(_feito(t) or (_assume(t) and not _PELA_EQUIPE.search(t)) for _, t in resto):
        return None   # outra pessoa já fez ou disse que faz
    r = next(((x, t) for x, t in resto if prazo_de(t, _f(x["ts"]))[0]), resto[0] if resto else None)
    return {"ts": m["ts"], "msg": m["ts"], "texto": texto[:1200], "quem": m.get("userName"), "quem_id": m.get("user"), "avatar": m.get("avatar"),
            "resposta": r and {"quem": r[0].get("userName"), "ts": r[0]["ts"], "texto": r[1][:300], "prazo": prazo_de(r[1], _f(r[0]["ts"]))[0]}}


def _nas_threads(v, minhas, seguidas, feitos, promessas, desde) -> list[dict]:
    """"deixa comigo" numa thread de canal. Com prazo já é uma promessa, e está em Prometi."""
    com_prazo, vistas, out = {p.get("ts") for p in promessas}, set(), []
    for m in sorted(minhas, key=lambda m: -_f(m["ts"])):
        ch, root = m.get("channel"), m.get("thread_ts")
        if m.get("tipo") != "canal" or not root or _f(m["ts"]) < desde or (ch, root) in vistas:
            continue
        if not _assume(texto_falado(sem_citacao(m.get("text") or "")).replace("’", "'").strip()):
            continue
        vistas.add((ch, root))
        if m["ts"] in com_prazo or ch in seguidas or f"{ch}:{root}" in seguidas or f"as:{ch}:{root}:{m['ts']}" in feitos:
            continue
        ck = f"as:{ch}:{root}"
        c = v.cache.get(ck)
        if not c and v._pode():
            msgs = v.ler(ch, root, None, 80)
            if msgs is not None:
                antes = [x for x in msgs if not x.get("eu") and not x.get("bot") and _f(x["ts"]) < _f(m["ts"])]
                pai = next((x for x in antes if x["ts"] == root), antes[-1] if antes else {})
                c = v.cache[ck] = {"checked": v.agora, "pai": {k: pai.get(k) for k in ("text", "userName", "user", "avatar")}}
        pai = (c or {}).get("pai") or {}
        out.append({"modo": "assumiu", "channel": ch, "root": root, "ts": m["ts"], "texto": (pai.get("text") or m.get("text") or "")[:300],
                    "quem": pai.get("userName"), "quem_id": pai.get("user"), "avatar": pai.get("avatar"), "nota": "",
                    "disse": (m.get("text") or "")[:200], "label": m.get("label")})
    return out


def para_o_claude(x: dict, me_nome: str, quando: str) -> str:
    """O que a própria conversa não mostra: como o trabalho chegou a você."""
    if x.get("modo") in ("passou", "apontou"):
        como = "encaminhou esta conversa para" if x["modo"] == "passou" else "falou do que foi pedido aqui com"
        return (f"{x.get('quem') or 'Um colega'} {como} {me_nome} numa mensagem direta em {quando}"
                + (f", dizendo: “{x['nota']}”" if x.get("nota") else "")
                + (f". {me_nome} respondeu: “{x['disse']}”" if x.get("disse") else "")
                + f". O trabalho pedido aqui a {x.get('quem') or 'esse colega'} passou a ser de {me_nome}.")
    if x.get("modo") in ("voltou", "levou"):
        r = x.get("resposta") or {}
        return ((f"{me_nome} já tinha avisado que terminou o que estava pedido aqui (“{x.get('disse') or ''}”). Depois disso, em {quando},"
                 f" {x.get('quem') or 'alguém'} pediu mais uma coisa: “{(x.get('texto') or '')[:300]}”." if x["modo"] == "voltou" else "")
                + (f" {me_nome} levou este pedido a {x.get('com') or 'um colega'} numa mensagem direta, dizendo: “{x['nota']}”." if x.get("nota") else "")
                + (f" {r.get('quem') or 'Um colega'} respondeu: “{r['texto']}”." if r.get("texto") else "")
                + f" O que foi pedido por último é trabalho de {me_nome}, e o prazo que um colega prometeu pela equipe vale para essa tarefa.").strip()
    return (f"em {quando}, {me_nome} escreveu “{x.get('disse') or ''}”. O que {me_nome} assumiu é o que veio logo antes dessa frase,"
            " e não um pedido mais antigo da conversa.")
