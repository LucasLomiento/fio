"""O que está esperando você e o que você está esperando, sem o Claude.

Tudo sai de olhar o Slack: quem falou por último numa DM, se você respondeu
(ou reagiu) depois de ser marcado numa thread, se alguém respondeu à sua
pergunta. As suas promessas ("te mando até umas 17h") saem das suas próprias
mensagens, com o prazo lido do texto.

Feito para gastar pouco do Slack: as suas mensagens recentes (uma busca)
respondem a maior parte; o resto é lido no máximo `orcamento` vezes por
varredura e guardado em cache (a conversa só é relida quando muda).
"""
from __future__ import annotations

import datetime as dt
import re
import time
from typing import Callable, Collection, Optional

SETE_DIAS = 7 * 86400
REVISAO_PROMESSA = 2 * 86400
SEM_RESPOSTA = 1800   # a sua pergunta entra em Aguardando depois de meia hora sem resposta
RAJADA = 1800  # mensagens com menos de 30 min entre si contam como uma cobrança só


def _f(ts) -> float:
    try:
        return float(ts or 0)
    except (TypeError, ValueError):
        return 0.0


_EMOJI = re.compile(r":[a-z0-9_+\-']+:|[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F\u200d]")
_GRATO = r"(?:obrigad[oa]s?|brigad[oa]|valeu+|vlw+|thanks?|thank you|thx|ty|gracias)"
_CERTO = (r"(?:ok+|okay|blz|beleza|show|top|perfeito|perfeita|combinado|fechado|fechou|tmj|junto|massa|boa|[óo]timo|legal|certo|"
          r"entendi|anotado|de nada|imagina|maravilha|great|perfect|sounds good|cool|nice|got it|noted|awesome|sure|np|"
          r"no worries|you'?re welcome|perfecto|dale|genial|listo|kk+|haha+|rs+)")
# com o que costuma vir junto: "obrigada pela força, viu", "thanks so much for the update", "show de bola". Cada palavra
# vai até o fim dela: sem isso, um "kkkkkkkkkkkkkkkk" comprido tem milhões de divisões e a varredura trava
_FECHA = re.compile(r"^(?:(?:muito |muitas |muchas |many |mt |mto |super |tamo |ta |tá )?(?:" + _GRATO +
                    r"(?:(?:[\s,]+(?:so much|very much|a lot|demais|mesmo))?\s+(?:pel[oa]s?|por|for)(?: the| your| a| o| tudo)? [\wÀ-ÿ]+)?|" + _CERTO +
                    r")(?![\wÀ-ÿ])(?:[\s,]+(?:demais|mesmo|viu|mano|cara|gente|pessoal|all|guys|again|de novo|so much|very much|a lot|de bola)(?![\wÀ-ÿ]))*[\s!.,]*)+$")
_GRATO_NOME = re.compile(r"\b(?i:(" + _GRATO + "|" + _CERTO + r"))[ ,]+[A-ZÀ-Ý][\wÀ-ÿ]+(?=\s*(?:[!.,]|$))")


def _fechamento(texto: str | None) -> bool:
    """'valeu!', 'ok 👍', 'perfeito, obrigada!' ou só emoji: encerra a conversa, não pede resposta.
    Link, código e citação ficam de fora ('valeu! <link do doc>' encerra); só um link ou só um log não encerra."""
    texto = texto or ""
    falado = texto_falado(texto)
    if "?" in falado or (texto.strip() and not falado):
        return False
    t = _GRATO_NOME.sub(r"\1", re.sub(r"@\S+(?:\s[A-ZÀ-Ý][\wÀ-ÿ]+)?", " ", falado))   # "obrigada, Rui!"
    t = re.sub(r"\s+", " ", _EMOJI.sub(" ", t.lower())).strip(" !.,~")
    return not t or (len(t) <= 60 and bool(_FECHA.match(t)))


def _sem_cortesia(itens: list[dict]) -> list[dict]:
    """O que ainda pede resposta. O "obrigada!" logo depois do pedido não é outro pedido nem o título dele; se só
    agradeceram, nada pede resposta."""
    return [d for d in itens if not _fechamento(d.get("text"))]


_PEDE = re.compile(r"\b(?:preciso|precisamos|precisava|consegue|conseguem|pode|podem|poderia|me (?:manda|envia|passa|avisa|diz)|"
                   r"por favor|pfv|please|pls|need|can you|could you)\b", re.I)


def vistos(feitos: dict, de: str = "ok:") -> dict:
    """chave da pendência -> até que mensagem você já dispensou ou resolveu (o "feito" é "ok:<chave>:<ts>").
    de: "eq:<pessoa>:" é o que você marcou na página de alguém da equipe."""
    out: dict = {}
    for chave in feitos or {}:
        if chave.startswith((de + "aw:", de + "pend:")):
            key, ts = chave[len(de):].rsplit(":", 1)
            if _f(ts) > _f(out.get(key)):
                out[key] = ts
    return out


def _depois_de_ver(itens: list[dict], visto, marcado: bool = False) -> tuple[list[dict], Optional[str]]:
    """O que chegou depois de você dispensar é um pedido novo, sem o antigo junto. O complemento logo em seguida que
    não pede nada ("segue o link") ainda é o que você dispensou. O segundo valor diz isso: até onde já foi visto."""
    if not visto:
        return itens, None
    corte = _f(visto)
    novos = [d for d in itens if _f(d.get("ts")) > corte]
    if any(marcado or d.get("mencionaMe") or _f(d.get("ts")) - corte > RAJADA or _tem_pergunta(d.get("text"))
           or _PEDE.search(texto_falado(d.get("text"))) for d in novos):
        return novos, None
    return [d for d in itens if _f(d.get("ts")) <= corte] or itens, visto


_CHAMA = re.compile(r"<@[A-Z0-9]+|<!(?:here|channel|everyone)")


def _para_mim(d: dict) -> bool:
    """Num grupo: quem marcou você, ou uma pergunta que não é para outra pessoa nem para todo mundo (@here)."""
    return bool(d.get("mencionaMe") or (_tem_pergunta(d.get("text")) and not d.get("paraOutros")))


def _depois_pendente(c: dict, minhas_thread: Optional[dict] = None, ch: str = "") -> list[dict]:
    """O que ainda pede resposta numa DM ou grupo já lido (o "depois" guardado no cache).
    minhas_thread: (canal, raiz) -> a sua última resposta naquela thread."""
    depois = c.get("depois") or []
    mt = minhas_thread or {}
    # reagir ou responder na thread de uma mensagem conta como resposta a ela (e ao que veio antes); também a sua
    # resposta na thread de onde veio uma resposta "também enviada para a conversa"
    depois = depois[1 + max((i for i, d in enumerate(depois) if d.get("reagi") or d.get("respondi") or
                             (d.get("thread_ts") and mt.get((ch, d["thread_ts"]), 0) > _f(d.get("ts")))),
                            default=-1):]
    return _sem_cortesia(depois)   # "valeu!", "ok 👍": não pede resposta


def _leve(m: dict) -> dict:
    return {k: m.get(k) for k in ("ts", "user", "userName", "avatar", "text", "eu", "thread_ts", "reagi")}


def _sobre(msgs: list[dict], depois: list[dict]) -> Optional[dict]:
    """A mensagem de outra conversa de que vocês falavam: "acho que sai rapidinho" sozinho não diz do quê."""
    for m in reversed(msgs):
        if m.get("partilha") and depois and _f(m["ts"]) <= _f(depois[-1]["ts"]):
            p = m["partilha"][-1]
            if _f(depois[0]["ts"]) - _f(m["ts"]) > 2 * 3600:
                return None
            return {"channel": p["channel"], "thread_ts": p.get("thread_ts") or p["ts"], "ts": p["ts"], "de": p.get("de") or "", "de_id": p.get("user"),
                    "texto": (p.get("text") or "")[:400], "label": p.get("label")}
    return None


def _cobrancas(msgs: list[dict]) -> int:
    n, ant = 0, None
    for m in msgs:
        if ant is None or m.get("user") != ant.get("user") or _f(m["ts"]) - _f(ant["ts"]) > RAJADA:
            n += 1
        ant = m
    return n


def mencoes_por_mensagem(itens: list[dict]) -> dict:
    """A raiz e as marcações de uma thread são uma só pendência, inclusive no grupo."""
    indice = {}
    for x in itens:
        if x.get("tipo") == "mencao" and x.get("channel"):
            for ts in [x.get("root"), x.get("ultima_ts"), *(m.get("ts") for m in x.get("marcacoes") or [])]:
                if ts:
                    indice[x["channel"], ts] = x
    return indice


# ---------------------------------------------------------------------------
# promessas: "te mando até umas 17h", "subo a correção hoje ainda", "I'll send it by 5pm"
# ---------------------------------------------------------------------------
# "vou atualizar o login até sexta", "coloco no ar amanhã": o que se faz no trabalho, dito por você
_FACO = (r"atualizo|coloco|crio|monto|configuro|instalo|migro|escrevo|adiciono|incluo|removo|altero|arrumo|organizo|finalizo|"
         r"concluo|verifico|analiso|compartilho|libero|trago|levo|refa[çc]o")
_FAZER = (r"atualizar|colocar|p[ôo]r|criar|montar|configurar|instalar|implementar|migrar|escrever|documentar|adicionar|incluir|"
          r"remover|tirar|trocar|alterar|mudar|arrumar|consertar|organizar|finalizar|concluir|completar|verificar|validar|checar|"
          r"analisar|traduzir|gravar|desenhar|compartilhar|liberar|aprovar|ativar|desativar|refazer|apresentar|investigar|"
          r"buscar|trazer|levar|pegar|dar uma olhada")
_VERBO = re.compile(
    r"\b(?:mando|envio|passo|subo|rodo|fa[çc]o|fecho|termino|entrego|reviso|olho|vejo|confiro|ajusto|corrijo|"
    r"publico|testo|preparo|resolvo|aviso|falo|retorno|respondo|ligo|agendo|marco|consigo|cubro|"
    r"mandar|enviar|passar|subir|rodar|fazer|fechar|terminar|entregar|revisar|olhar|ver|conferir|ajustar|"
    r"corrigir|publicar|testar|preparar|resolver|avisar|retornar|responder|ligar|agendar|marcar|" + _FACO + "|" + _FAZER + r")\b"
    r"|\b(?:entregamos|mandamos|enviamos|subimos|terminamos|fechamos|passamos|publicamos|rodamos|resolvemos)\b"
    r"|\b(?:deliver|send|share|finish|fix|review|check|update|push|deploy|publish|ship|migrate|prepare|test|"
    r"create|write|implement|finali[sz]e|configure|investigate|set up|get back|follow up|have (?:it|this|that|them|everything) (?:ready|done))\b"
    r"|\b(?:i'?ll|i will|we'?ll|we will|will send|will do|will have|going to)\b", re.I)
# pedido a outra pessoa ("consegue me mandar até 17h?") não é promessa sua
_PEDIDO = re.compile(r"\b(?:consegue|conseguem|pode|podem|poderia|poderiam|voc[êe]|vc|can you|could you|would you|"
                     r"please|pls|por favor|pfv|favor)\b", re.I)
_MINHA = re.compile(r"\b(?:eu|te|vou|j[áa]|consigo|vamos|a gente|n[óo]s|conseguimos|"
                    r"i'?ll|i will|i can|we|we'?ll|we will|we can)\b", re.I)
# pergunta não é promessa ("Quem vai rodar o deploy amanhã?"), a não ser que só confirme ("te mando amanhã, pode ser?")
# ou que você diga o que vai fazer ("vou mandar amanhã?")
_FIM_CONFIRMA = re.compile(r"[,\s]+(?:ok|okay|pode ser|pode|serve|beleza|blz|certo|certinho|t[áa](?: bom| ok| certo)?|"
                           r"tudo (?:bem|certo)|fechado|fechou|combinado|ok pra (?:voc[êe]|vc)|right|alright|sounds good|"
                           r"is that (?:ok(?:ay)?|fine|alright)|(?:does|would) that work(?: for you)?|works for you)\s*\?+$", re.I)
_FUTURO_MEU = re.compile(r"\b(?:vou|te mando|te envio|te passo|i'?ll|i will)\b", re.I)
# o que já passou ("Ontem eu fiz o deploy às 15h") não é promessa; "ontem não deu, te mando hoje" é
_ONTEM = re.compile(r"\b(?:ontem|yesterday)\b", re.I)
# em cada oração: "não vou publicar hoje", "obrigado por enviar hoje", "o cliente vai mandar", "a reunião pra revisar o
# guia" têm verbo e prazo, mas não são promessa sua; "não consigo hoje, mando amanhã" ainda promete o amanhã
_ORACAO = re.compile(r"([,;:]\s+|\s+[-–—]\s+|(?<=[.!?])\s+|\s+(?:mas|por[ée]m|but)\s+)", re.I)
_NEGA = re.compile(r"\b(?:n[ãa]o|nem|nunca)\s+(?:(?:te|lhe|me|eu|a gente|o|a)\s+)?(?:vou|vamos|vai|v[ãa]o|consigo|conseguimos|consegue|"
                   r"posso|podemos|d[áa]|prometo|garanto|sei se|acho que|mando|envio|passo|subo|rodo|fa[çc]o|fecho|termino|entrego|"
                   r"reviso|publico|testo|preparo|resolvo|" + _FACO + r")\b(?!.{0,12}\b(?:esquecer|falhar|atrasar))"
                   r"|\b(?:won'?t|can'?t|cannot|will not|not going to|not able to|unable to|don'?t think)\b"
                   r"(?!.{0,8}\b(?:forget|miss)\b)", re.I)
_GRATO_POR = re.compile(r"\b" + _GRATO + r"\s+(?:por|pel[oa]s?|for)\b", re.I)
_EU = re.compile(r"\b(?:eu|vou|vamos|consigo|conseguimos|a gente|i|we|you|i'?ll|we'?ll)\b", re.I)
_OUTRO_VAI = re.compile(r"\b(?:vai|v[ãa]o)\b|\b(?!(?:and|then|so|also)\b)[\w']+\s+will\b", re.I)
_ANTES_DE_FINALIDADE = re.compile(r"(?:\b(?:pra|para|por)|(?<!need )(?<!have )(?<!want )\bto)\s+$", re.I)
_AGORA_EU = re.compile(r"\b(?:vou|vamos|i'?ll|i will|we'?ll|mando|envio|passo|subo|rodo|fa[çc]o|fecho|termino|"
                       r"entrego|reviso|olho|confiro|ajusto|corrijo|publico|testo|preparo|resolvo|aviso|retorno|"
                       r"respondo|" + _FACO + r")\b", re.I)


def _minha_parte(frase: str) -> str:
    """A frase sem as orações em que você não assume nada."""
    partes, out = _ORACAO.split(frase), ""
    for i in range(0, len(partes), 2):
        o = partes[i]
        verbos = list(_VERBO.finditer(o))
        if _NEGA.search(o) or _GRATO_POR.search(o) or (not _EU.search(o) and (
                _OUTRO_VAI.search(o) or (verbos and all(_ANTES_DE_FINALIDADE.search(o[:v.start()]) for v in verbos)))):
            continue
        out += o + (partes[i + 1] if i + 1 < len(partes) else "")
    return out.strip()


def _pergunta(frase: str) -> bool:
    f = (frase or "").strip()
    return f.endswith("?") and not _FIM_CONFIRMA.search(f) and not _FUTURO_MEU.search(f)


_DIAS = {"segunda": 0, "terça": 1, "terca": 1, "quarta": 2, "quinta": 3, "sexta": 4, "sábado": 5, "sabado": 5,
         "domingo": 6, "monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4, "saturday": 5,
         "sunday": 6}
_MESES = {"janeiro": 1, "january": 1, "jan": 1, "fevereiro": 2, "february": 2, "fev": 2, "feb": 2,
          "março": 3, "marco": 3, "march": 3, "abril": 4, "april": 4, "abr": 4, "apr": 4, "maio": 5,
          "junho": 6, "june": 6, "jun": 6, "julho": 7, "july": 7, "jul": 7, "agosto": 8, "august": 8, "ago": 8,
          "aug": 8, "setembro": 9, "september": 9, "sep": 9, "sept": 9, "outubro": 10, "october": 10, "oct": 10,
          "novembro": 11, "november": 11, "nov": 11, "dezembro": 12, "december": 12, "dez": 12, "dec": 12}
# (sem "mar", "set", "out", "may", "mai": são palavras comuns — "carry out 3 tests" não é 3 de outubro)
_MES = "|".join(sorted(_MESES, key=len, reverse=True))
_RE_DATA_MES = re.compile(r"\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+(?:de\s+|of\s+)?(" + _MES + r")\b\.?"
                          r"|(" + _MES + r")\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b)", re.I)
_RE_DATA_NUM = re.compile(r"(?<![\d/.:#])(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?(?![\d/])")
_RE_DIA_N = re.compile(r"\b(?:at[ée] o |no |at[ée] )?dia (\d{1,2})\b", re.I)
_RE_DIA = re.compile(r"\b(" + "|".join(sorted(_DIAS, key=len, reverse=True)) + r")(?:-feira)?\b", re.I)
_RE_REL = re.compile(r"\b(?:daqui|em|in)\s+(?:a\s+|uns\s+|umas\s+|about\s+)?(\d{1,3})\s*(min|minutos|minutes|h|horas?|hours?)\b", re.I)
# "17h", "17h30", "17hs", "17:30", "às 17 horas", "pelas 15 horas"; "10 horas" solto é duração, não hora
_RE_HORA = re.compile(r"(?<![\d/.,])(\d{1,2})\s*(?:h(?:rs?|s)?(?![a-zà-ÿ])|:)\s*(\d{2})?(?![\d%])"
                      r"|\b(?:[àa]s|pelas)\s+(\d{1,2})\s*horas?\b", re.I)
_RE_AMPM = re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b", re.I)
# "segunda" a "sexta" também são ordinais ("a segunda parte", "a quinta versão"): valem como dia com "-feira",
# depois de "na", "até", "pra"... ou soltos antes de hora, pontuação ou fim ("mando sexta", "sexta 17h")
_ORDINAIS = {"segunda", "terça", "terca", "quarta", "quinta", "sexta"}
_ANTES_DO_DIA = re.compile(r"\b(?:na|nesta|nessa|esta|essa|at[ée]|de|da|pra|para|pr[óo]xima|toda|todas|"
                           r"on|by|next|this|until|till)\s+$", re.I)
_DEPOIS_DO_DIA = re.compile(r"\s*(?:$|[.,;:!?)\-]|\d|(?:de|à|às|as|a|o|os|e|ou|que|cedo|logo|pela|pelo|no|na|"
                            r"at[ée]|eu|te|vou|manh[ãa]|tarde|noite|agora|mesmo|sem|com)\b)", re.I)
# "3/4 dos testes" é fração, não 3 de abril (com "até", "dia"… antes, é data)
_FRACAO = re.compile(r"\s+(?:d[oa]s?|of)\b", re.I)
_CONTEXTO_DATA = re.compile(r"\b(?:at[ée]|dia|em|no|na|pra|para|prazo|by|on|until|till|due|before)\s+$", re.I)
_PERIODOS = [
    (re.compile(r"\b(?:fim|final) do dia\b|\beod\b|\bend of (?:the )?day\b|\bfim da tarde\b", re.I), (18, 0)),
    (re.compile(r"\bdepois do almo[çc]o\b|\bafter lunch\b", re.I), (14, 0)),
    (re.compile(r"\bmeio[- ]dia\b|\bnoon\b", re.I), (12, 0)),
    (re.compile(r"\b(?:de|pela) manh[ãa]\b|\bthis morning\b|\bin the morning\b", re.I), (12, 0)),
    (re.compile(r"\b(?:[àa]|de|pela) tarde\b|\bthis afternoon\b|\bin the afternoon\b", re.I), (18, 0)),
]


# mensagem compartilhada (o Slack resume como "[December 10th, 2026 6:08 PM] lucas: texto") e citação ("> texto"):
# é o que alguém escreveu antes, não o que você está dizendo agora
_RE_COMPARTILHADA = re.compile(r"(?m)^[ \t]*\[[^\]\n]{0,60}?\d{1,2}:\d{2}[^\]\n]{0,20}\][ \t]*[^\n:\[\]]{1,60}:[ \t]")


def sem_citacao(texto: str) -> str:
    """O texto sem o que veio de outro lugar: a mensagem compartilhada (dali até o fim) e as linhas citadas."""
    t = texto or ""
    m = _RE_COMPARTILHADA.search(t)
    if m:
        t = t[:m.start()]
    return "\n".join(x for x in t.splitlines() if not x.lstrip().startswith((">", "&gt;"))).strip()


_NOME_MARCADO = re.compile(r"@([A-ZÀ-Ý][\wÀ-ÿ]+(?: [A-ZÀ-Ý][\wÀ-ÿ]+)?)")
_CODIGO = re.compile(r"```.*?```|`[^`\n]+`", re.S)
# o link não leva a pontuação colada no fim ('revisa <PR>?' continua pergunta), o mesmo critério do linkify da tela
_URL = re.compile(r"https?://\S*[^\s?!.,;:)\]]")


def texto_falado(texto: str | None) -> str:
    """O que a pessoa disse com as próprias palavras: sem código colado (um log com '14:02 … deploy' não é
    promessa), sem o que veio de outro lugar (sem_citacao) e sem links (o '?' de '…/edit?usp=sharing' não é
    pergunta)."""
    t = sem_citacao(_CODIGO.sub(" ", texto or ""))
    return "\n".join(re.sub(r"[ \t]+", " ", x).strip() for x in _URL.sub(" ", t).splitlines()).strip()


def _tem_pergunta(texto: str | None) -> bool:
    return "?" in texto_falado(texto)


def _data_plausivel(base: dt.datetime, dia: int, mes: int, ano: Optional[int]) -> Optional[dt.date]:
    """Uma data citada como prazo: de ontem até uns 4 meses à frente (o resto é outra coisa: "24/7", versão)."""
    anos = [ano] if ano else [base.year, base.year + 1]
    for a in anos:
        try:
            d = dt.date(a, mes, dia)
        except ValueError:
            continue
        if base.date() - dt.timedelta(days=1) <= d <= base.date() + dt.timedelta(days=120):
            return d
    return None


def _data_explicita(t: str, base: dt.datetime) -> tuple[Optional[dt.date], Optional[str]]:
    """'December 15', '15 de dezembro', '15/12', '12/15' (jeito americano), 'dia 15'."""
    m = _RE_DATA_MES.search(t)
    if m:
        if m.group(1):
            dia, mes = int(m.group(1)), _MESES[m.group(2).lower()]
        else:
            dia, mes = int(m.group(4)), _MESES[m.group(3).lower()]
        d = _data_plausivel(base, dia, mes, None)
        if d:
            return d, m.group(0)
    for m in _RE_DATA_NUM.finditer(t):
        a, b = int(m.group(1)), int(m.group(2))
        if not m.group(3) and not _CONTEXTO_DATA.search(t[:m.start()]) and _FRACAO.match(t, m.end()):
            continue   # "3/4 dos testes": fração ("entrego 2/3" é 2 de março)
        ano = int(m.group(3)) if m.group(3) else None
        if ano and ano < 100:
            ano += 2000
        # dd/mm (o nosso); mm/dd só quando dd/mm não existe ("12/15")
        d = _data_plausivel(base, a, b, ano) if b <= 12 else None
        if not d and a <= 12 < b:
            d = _data_plausivel(base, b, a, ano)
        if d:
            return d, m.group(0)
    m = _RE_DIA_N.search(t)
    if m:
        n = int(m.group(1))
        for mes_ano in ((base.month, base.year), ((base.month % 12) + 1, base.year + (base.month == 12))):
            try:
                d = dt.date(mes_ano[1], mes_ano[0], n)
            except ValueError:
                continue
            if d >= base.date():
                return d, m.group(0)
    return None, None


def _dia_da_semana(low: str, md) -> bool:
    """'sexta', 'até sexta', 'sexta-feira' são dia; 'a quinta versão' é ordinal."""
    if md.group(1) not in _ORDINAIS or md.group(0).endswith("-feira"):
        return True
    return bool(_ANTES_DO_DIA.search(low[:md.start()]) or _DEPOIS_DO_DIA.match(low, md.end()))


def prazo_de(texto: str, quando: float) -> tuple[Optional[str], Optional[str]]:
    """Lê um prazo do texto. Devolve (ISO, trecho que deu o prazo) ou (None, None).
    ISO com hora ("2026-12-09T17:00") ou só data ("2026-12-10")."""
    base = dt.datetime.fromtimestamp(quando)
    t = texto or ""
    m = _RE_REL.search(t)
    if m:
        n, u = int(m.group(1)), m.group(2).lower()
        delta = dt.timedelta(minutes=n) if u.startswith("min") else dt.timedelta(hours=n)
        return (base + delta).isoformat(timespec="minutes"), m.group(0)

    dia: Optional[dt.date] = None
    trecho = None
    low = t.lower()
    explicita, tr = _data_explicita(t, base)
    if explicita:
        dia, trecho = explicita, tr
    elif re.search(r"\b(?:amanh[ãa]|tomorrow)\b", low):
        dia, trecho = base.date() + dt.timedelta(days=1), "amanhã"
    elif re.search(r"\b(?:hoje|hj|today|tonight)\b", low):
        dia, trecho = base.date(), "hoje"
    elif re.search(r"\b(?:semana que vem|pr[óo]xima semana|next week)\b", low):
        dia, trecho = base.date() + dt.timedelta(days=7 - base.weekday()), "semana que vem"
    else:
        md = next((x for x in _RE_DIA.finditer(low) if _dia_da_semana(low, x)), None)
        if md:
            alvo = _DIAS[md.group(1)]
            adiante = (alvo - base.weekday()) % 7 or 7
            dia, trecho = base.date() + dt.timedelta(days=adiante), md.group(0)

    hora = None
    for ma in _RE_AMPM.finditer(t):
        h, mi = int(ma.group(1)), int(ma.group(2) or 0)
        if h <= 12 and mi <= 59:   # "5:60pm" (erro de digitação) não é hora
            hora, trecho = (h % 12 + (12 if ma.group(3).lower() == "pm" else 0), mi), ma.group(0)
            break
    if hora is None:
        for mh in _RE_HORA.finditer(t):
            h, mi = int(mh.group(1) or mh.group(3)), int(mh.group(2) or 0)
            if 0 <= h <= 23 and 0 <= mi <= 59 and (h >= 6 or mh.group(2)):
                hora, trecho = (h, mi), mh.group(0).strip()
                break
        if hora is None:
            for rx, hm in _PERIODOS:
                mp = rx.search(t)
                if mp:
                    hora, trecho = hm, mp.group(0)
                    break

    if dia is None and hora is None:
        return None, None
    if hora is None:
        return dia.isoformat(), trecho
    d = dia or base.date()
    alvo = dt.datetime.combine(d, dt.time(*hora))
    if dia is None and alvo < base:          # "te mando até 9h" dito às 18h -> amanhã às 9h
        alvo += dt.timedelta(days=1)
    return alvo.isoformat(timespec="minutes"), trecho


def _frase(texto: str, trecho: Optional[str]) -> str:
    """A linha/frase da mensagem onde está a promessa."""
    partes = [p.strip() for p in re.split(r"(?<=[.!?])\s+|\n", texto or "") if p.strip()]
    if trecho:
        for p in partes:
            if trecho.lower() in p.lower():
                if len(p) < 40 and len(partes) > 1:   # frase curta demais: junta com a anterior
                    i = partes.index(p)
                    if i:
                        return (partes[i - 1] + " " + p)[:160]
                return p[:160]
    return (texto or "").strip()[:160]


def promessas(minhas: list[dict], agora: Optional[float] = None, *, incluir_vencidas=False) -> list[dict]:
    """minhas: as suas mensagens recentes (text já legível, raw com os <@id>)."""
    agora = agora or time.time()
    out = []
    for m in minhas:
        ts = _f(m.get("ts"))
        txt = sem_citacao(m.get("text") or "")
        # sem log ou código colado, sem links e sem o nome dos arquivos: o prazo sai do que você disse
        falado = "\n".join(x for x in texto_falado(m.get("text")).replace("’", "'").splitlines() if not x.startswith("📎"))
        if not _VERBO.search(falado):
            continue
        # frase a frase (e duas seguidas, para "Vou mandar o relatório. Até sexta."): a mesma mensagem pode
        # trazer uma promessa e um pedido ("We can deliver by Tuesday. Could you add me to the repo?")
        frases = [p.strip() for p in re.split(r"(?<=[.!?])\s+|\n+", falado) if p.strip()]
        cands = [(f, None) for f in frases] + [(frases[i] + " " + frases[i + 1], frases[i])
                                               for i in range(len(frases) - 1)]
        prazo = trecho = frase = None
        for f, antes in cands:
            meu = _minha_parte(f)
            # o "pode?" / "ok pra você?" do fim só confirma: não faz da frase um pedido
            if not _VERBO.search(meu) or (_PEDIDO.search(_FIM_CONFIRMA.sub("", f)) and not (_MINHA.search(meu) or _AGORA_EU.search(meu))):
                continue
            # pergunta ("Quem vai rodar o deploy? Amanhã.") e o que já passou ("Ontem fiz o deploy às 15h")
            if _pergunta(f) or (antes and _pergunta(antes) and not _VERBO.search(f[len(antes):])):
                continue
            if _ONTEM.search(f) and not _AGORA_EU.search(f):
                continue
            prazo, trecho = prazo_de(meu, ts)
            if prazo:
                frase = f
                break
        if not prazo:
            continue
        # prazo vencido há mais de 2 dias: já não é o que importa hoje; e prazo antes da própria mensagem não é prazo
        fim = dt.datetime.fromisoformat(prazo if "T" in prazo else prazo + "T23:59").timestamp()
        if fim < ts or (not incluir_vencidas and agora - fim > REVISAO_PROMESSA):
            continue
        out.append({
            "key": f"pr:{m.get('channel')}:{m.get('ts')}",
            "texto": frase[:160] if len(frase) >= 40 else _frase(falado, trecho), "mensagem": txt[:400],
            "prazo": prazo, "label": m.get("label"), "channel": m.get("channel"), "thread_ts": m.get("thread_ts"),
            "ts": m.get("ts"), "permalink": m.get("permalink"), "origem": "mensagem",
        })
    return out


def _fim_prazo(prazo: Optional[str]) -> Optional[float]:
    try:
        return dt.datetime.fromisoformat(prazo if "T" in prazo else prazo + "T23:59").timestamp()
    except (TypeError, ValueError):
        return None


def assuntos_da_pessoa(assuntos: list, itens: list[dict]) -> list[dict]:
    """O que o Claude devolveu (números I#) com as chaves que a janela conhece. Cada item vale uma vez; número que não
    existe, entrega sem item e assunto vazio saem: a janela mostra o que sobrou como estava."""
    from . import caderno
    usados: set = set()

    def chaves(ns) -> list[str]:
        out = []
        for n in ns or []:
            if isinstance(n, int) and 0 < n <= len(itens) and n not in usados:
                usados.add(n)
                out.append(itens[n - 1]["key"])
        return out
    prontos = []
    for a in assuntos:
        if not isinstance(a, dict) or not str(a.get("titulo") or "").strip():
            continue
        entregas = []
        for e in a.get("entregas") or []:
            ks = chaves(e.get("itens")) if str(e.get("texto") or "").strip() else []
            if ks:
                entregas.append({"texto": str(e["texto"]).strip()[:200], "prazo": caderno._prazo(e.get("prazo")), "keys": ks})
        outros = chaves(a.get("outros"))
        if entregas or outros:
            prontos.append({"titulo": str(a["titulo"]).strip()[:90], "resumo": str(a.get("resumo") or "").strip()[:400],
                            "entregas": entregas, "outros": outros})
    return prontos


def promessas_adiadas(d: dict, agora: Optional[float] = None) -> set[str]:
    """Mesmo se o computador dormiu, as 48h para rever a promessa contam da volta efetiva."""
    agora = agora or time.time()
    avisos = d.get("avisados") or {}
    manter = {k for k in d.get("adiados") or {} if k.startswith("pr:") and "adiado:" + k not in avisos}
    manter.update(k.removeprefix("adiado:") for k, t in avisos.items()
                  if k.startswith("adiado:pr:") and agora - t <= REVISAO_PROMESSA)
    return manter.difference(d.get("feitos") or {})


def juntar_promessas(antigas: list[dict], novas: list[dict], agora: Optional[float] = None,
                     relidas: Optional[list[dict]] = None, *, manter: Collection[str] = ()) -> list[dict]:
    """A busca só traz as últimas 100 mensagens da pessoa: uma promessa de dias atrás (com prazo ainda
    pela frente) some dela. Fica por dois dias após o prazo ou a volta do adiamento, o que vier por último.
    relidas: as mensagens que a busca trouxe agora; a que está nelas e deixou de ser promessa (regra nova,
    mensagem editada) sai."""
    agora = agora or time.time()
    chaves = {p.get("key") for p in novas}
    vistas = {f"pr:{m.get('channel')}:{m.get('ts')}": m for m in relidas or []}
    out = list(novas)
    if manter:
        # A mensagem foi relida, mas saiu da lista por idade ou edição. Confira a versão atual.
        vencidas = [m for k, m in vistas.items() if k in manter and k not in chaves]
        out.extend(promessas(vencidas, agora, incluir_vencidas=True))
    for p in antigas or []:
        if not isinstance(p, dict) or p.get("key") in chaves or p.get("key") in vistas:
            continue
        fim = _fim_prazo(p.get("prazo"))
        if fim is None or (agora - fim > REVISAO_PROMESSA and p.get("key") not in manter):
            continue
        if fim < _f(p.get("ts")) or not sem_citacao(p.get("mensagem") or p.get("texto") or ""):
            continue   # guardada antes destas regras: prazo antes da mensagem, ou só uma mensagem compartilhada
        out.append(p)
        chaves.add(p.get("key"))
    return out


# ---------------------------------------------------------------------------
# conversas acompanhadas: o que já dá para dizer antes de o Claude ler (com as mensagens que o Fio já guardou)
# ---------------------------------------------------------------------------
def _raiz(m: dict) -> str:
    return m.get("thread_ts") or m["ts"]


def esperando(c: dict, agora: Optional[float] = None, visto=None) -> Optional[dict]:
    """O pedido que chegou numa conversa acompanhada e que o Claude ainda não leu: na direta, qualquer mensagem
    depois da sua última; no canal, a que marca você e ficou sem a sua resposta. Lida, vale o que o Claude disser."""
    pend = set(c.get("pendentes") or [])
    if not pend:
        return None
    dm = (c.get("channel") or "").startswith("D")
    agora = agora or time.time()
    msgs = [m for m in c.get("mensagens") or [] if not m.get("bot")]
    minhas: dict = {}   # raiz -> a sua última mensagem naquela thread ("": fora de thread)
    for m in msgs:
        if m.get("eu"):
            for r in {_raiz(m), m.get("thread_ts") or ""}:
                minhas[r] = max(minhas.get(r, 0), _f(m["ts"]))
    pedidos = []
    for m in msgs:
        ts = _f(m["ts"])
        if m.get("eu") or m["ts"] not in pend or agora - ts > SETE_DIAS or not (dm or m.get("mencionaMe")):
            continue
        if max(minhas.get(_raiz(m), 0), 0 if m.get("thread_ts") and not dm else minhas.get("", 0)) > ts:
            continue   # você já respondeu, na thread dela ou logo abaixo
        pedidos.append(m)
    pedidos, visto = _depois_de_ver(_sem_cortesia(pedidos), visto)
    if not pedidos:
        return None
    ult = pedidos[-1]
    return {"desde": pedidos[0]["ts"], "ultima_ts": visto or ult["ts"], "n": _cobrancas(pedidos), "de": ult.get("userName"),
            "avatar": ult.get("avatar"), "texto": ult.get("text"), "thread_ts": ult.get("thread_ts"),
            "pessoas": sorted({m.get("userName") or "?" for m in pedidos})}


def perguntas_seguidas(seguidas: dict, grupos=(), agora: Optional[float] = None) -> list[dict]:
    """As suas perguntas sem resposta nas conversas acompanhadas. O Claude só lê quando outra pessoa escreve: se
    ninguém responde, ele não vê a pergunta. As regras são as da varredura, sem nenhuma leitura no Slack.
    grupos: os ids das conversas em grupo (como na direta, conta a sua última mensagem ali)."""
    agora, out = agora or time.time(), []
    for k, c in list(seguidas.items()):
        ch, th = c.get("channel") or k.split(":")[0], c.get("thread_ts")
        dm, pend = ch.startswith("D"), set(c.get("pendentes") or [])
        direta = (dm or ch in grupos) and not th
        msgs = [m for m in c.get("mensagens") or [] if not m.get("bot")]
        vistas = set()
        for i in range(len(msgs) - 1, -1, -1):
            m = msgs[i]
            raiz, idade, txt = _raiz(m), agora - _f(m["ts"]), sem_citacao(m.get("text") or "")
            if not m.get("eu") or raiz in vistas:
                continue
            vistas.add(raiz)   # a sua última mensagem ali é a que conta
            if (m["ts"] not in pend or not _tem_pergunta(txt)
                    or not (SEM_RESPOSTA < idade < (SETE_DIAS if direta else 3 * 86400))
                    or not (direta or th or m.get("thread_ts") or m.get("marquei"))):
                continue
            depois = msgs[i + 1:]
            if any(_raiz(x) == raiz for x in depois) or (direta and any(not x.get("thread_ts") for x in depois)):
                continue
            # pergunta solta no canal: também vale a resposta solta de quem você marcou, falando com você
            if not direta and not m.get("thread_ts") and any(
                    x.get("user") in (m.get("marquei") or []) and x.get("mencionaMe") and not _tem_pergunta(x.get("text"))
                    for x in depois):
                continue
            nome = c.get("name") or ""
            quem = nome.lstrip("@") if dm else ", ".join(sorted(set(_NOME_MARCADO.findall(txt)))) or None
            out.append({"key": f"ao:{ch}" if direta else f"ao:{ch}:{raiz}", "tipo": "dm" if dm else "canal", "channel": ch,
                        "thread_ts": m.get("thread_ts") or th or None, "ts": m["ts"], "texto": txt, "quem": quem,
                        "label": nome, "permalink": m.get("permalink"), "seguida": k})
    return out


# ---------------------------------------------------------------------------
# a varredura
# ---------------------------------------------------------------------------
class Varredura:
    def __init__(self, me_id: str, ler: Callable[..., Optional[list[dict]]], cache: dict,
                 agora: Optional[float] = None, orcamento: int = 8, vistos: Optional[dict] = None):
        self.me = me_id
        self.vistos = vistos or {}   # o que você já dispensou, de vistos()
        self.ler = ler            # ler(channel, thread_ts, oldest, limite) -> mensagens preparadas, ou None
        self.cache = cache
        self.agora = agora or time.time()
        self.orcamento = orcamento
        self.lidas = 0
        self.faltou = False   # o orçamento acabou com coisa por ler
        self.lidas_dm: dict[str, list[dict]] = {}   # as diretas que esta varredura já leu (assumidas.py aproveita)

    def _pode(self) -> bool:
        if self.lidas >= self.orcamento:
            self.faltou = True
            return False
        self.lidas += 1
        return True

    def rodar(self, recentes: list[dict], mencoes: list[dict], minhas: list[dict],
              seguidas: set[str]) -> dict:
        agora = self.agora
        canais_seguidos = {k for k in seguidas if ":" not in k}
        minhas_top: dict[str, dict] = {}
        minhas_thread: dict[tuple, float] = {}
        for m in minhas:
            ts = _f(m["ts"])
            root = m.get("thread_ts")
            if root:
                k = (m["channel"], root)
                minhas_thread[k] = max(minhas_thread.get(k, 0), ts)
            else:
                if ts > _f((minhas_top.get(m["channel"]) or {}).get("ts")):
                    minhas_top[m["channel"]] = m
                k = (m["channel"], m["ts"])           # você abriu a thread
                minhas_thread[k] = max(minhas_thread.get(k, 0), ts)

        voce: list[dict] = []
        outros: list[dict] = []

        # 1) menções em canais e threads (as novas primeiro: são as que mais importam)
        grupos: dict[tuple, list[dict]] = {}
        for m in mencoes:
            ch = m.get("channel") or ""
            # de app (webhook, alerta de plantão): não há pessoa esperando resposta, nem leitura a gastar
            if m.get("dm") or m.get("bot") or ch.startswith("D") or agora - _f(m["ts"]) > SETE_DIAS:
                continue
            root = m.get("thread_ts") or m["ts"]
            if ch in canais_seguidos or f"{ch}:{root}" in seguidas:
                continue
            grupos.setdefault((ch, root), []).append(m)
        ordem = sorted(grupos.items(), key=lambda kv: -max(_f(x["ts"]) for x in kv[1]))
        for (ch, root), ms in ordem:
            ms = sorted({m["ts"]: m for m in ms}.values(), key=lambda x: _f(x["ts"]))
            ultima = ms[-1]
            L = _f(ultima["ts"])
            ck = f"th:{ch}:{root}"
            na_thread = bool(ultima.get("thread_ts"))
            if minhas_thread.get((ch, root), 0) > L or (not na_thread and _f((minhas_top.get(ch) or {}).get("ts")) > L):
                self.cache[ck] = {"L": L, "respondida": True, "checked": agora}
                continue
            c = self.cache.get(ck)
            if c and c.get("L") == L and (c.get("respondida") or c.get("sem_pedido")):
                continue
            if (not c or c.get("L") != L or agora - c.get("checked", 0) > 900) and self._pode():
                msgs = self.ler(ch, root, None, 80)
                if msgs is not None:
                    self.cache[ck] = c = self._resumo_thread(msgs, L, root)
                    if c.get("respondida") or c.get("sem_pedido"):
                        continue
            c = self.cache.get(ck) if (self.cache.get(ck) or {}).get("L") == L else None
            if c and c.get("pedidos"):
                pedidos, visto = _depois_de_ver(_sem_cortesia(c["pedidos"]), self.vistos.get(f"aw:{ch}:{root}"), True)
                if not pedidos:
                    continue   # só agradeceram
                ult = pedidos[-1]
                item = {"desde": pedidos[0]["ts"], "ultima_ts": visto or ult["ts"], "de": ult.get("userName"),
                        "de_id": ult.get("user"), "avatar": ult.get("avatar"), "texto": ult.get("text"),
                        "n": _cobrancas(pedidos), "contexto": c.get("contexto") or [], "titulo": c.get("titulo"),
                        "pessoas": sorted({p.get("userName") or "?" for p in pedidos})}
            else:   # ainda não deu para ler a thread: fica com o que a busca trouxe
                pedidos = ms = _depois_de_ver(ms, self.vistos.get(f"aw:{ch}:{root}"), True)[0]
                item = {"desde": ms[0]["ts"], "ultima_ts": ultima["ts"], "de": ultima.get("userName"),
                        "de_id": ultima.get("user"), "avatar": ultima.get("avatar"), "texto": ultima.get("text"),
                        "n": _cobrancas(ms), "contexto": [_leve(x) for x in ms[-4:]], "titulo": None,
                        "pessoas": sorted({x.get("userName") or "?" for x in ms})}
            voce.append({**item, "key": f"aw:{ch}:{root}", "tipo": "mencao", "channel": ch,
                         "marcacoes": [_leve(m) for m in pedidos[-10:]],
                         "thread_ts": root if (na_thread or (c or {}).get("tem_thread")) else None,
                         "root": root, "label": ultima.get("channelName"), "permalink": ultima.get("permalink")})

        # 2) DMs e grupos: quem falou por último?
        marcadas = mencoes_por_mensagem(voce)
        for r in recentes:
            if r.get("tipo") not in ("dm", "grupo") or not r.get("latest"):
                continue
            if r.get("user") and r.get("user") == self.me:
                continue
            ch, latest = r["id"], _f(r["latest"])
            if agora - latest > SETE_DIAS or ch in canais_seguidos:
                continue
            ck = f"dm:{ch}"
            mt = minhas_top.get(ch)
            if mt and _f(mt["ts"]) >= latest - 1e-6:
                self.cache[ck] = {"latest": r["latest"], "eu_ultimo": True, "depois": [], "checked": agora,
                                  "minha": _leve(mt), "contexto": (self.cache.get(ck) or {}).get("contexto") or [_leve(mt)]}
            else:
                c = self.cache.get(ck)
                # quem ainda espera resposta é relido a cada 15 min: reagir ou responder na thread não muda o
                # "latest". O que já não pede resposta ("valeu!", só conversa no grupo) não gasta leitura.
                espera = _depois_pendente(c, minhas_thread, ch) if c else []
                if r.get("tipo") == "grupo":
                    espera = [d for d in espera if _para_mim(d)]
                # a última mensagem que o Slack conta não está entre as lidas (a leitura veio antes dela): não dá para
                # dizer que você já respondeu
                falta = bool(c) and not r.get("app") and _f(((c.get("contexto") or [{}])[-1]).get("ts")) < latest - 1e-6
                if ((not c or c.get("latest") != r["latest"] or ((espera or falta) and agora - c.get("checked", 0) > 900))
                        and self._pode()):
                    msgs = self.ler(ch, None, f"{agora - SETE_DIAS:.6f}", 20)
                    if msgs is not None:
                        self.lidas_dm[ch] = msgs
                        self.cache[ck] = self._resumo_dm(msgs, r["latest"])
            c = self.cache.get(ck)
            if not c:
                continue
            # a sua resposta na thread de uma mensagem "também enviada para a conversa" (o Slack só marca o
            # respondi na raiz): fica marcada no cache, e a ponte conta como respondida em "Fechar o dia"
            for d in c.get("depois") or []:
                if d.get("thread_ts") and minhas_thread.get((ch, d["thread_ts"]), 0) > _f(d.get("ts")):
                    d["respondi"] = True
            depois = _depois_pendente(c, minhas_thread, ch)
            if depois and not c.get("reagi"):
                if r.get("tipo") == "grupo":
                    # As falas entre pedidos não são cobranças. Uma resposta na thread
                    # pode já ter resolvido uma menção que ainda aparece no grupo.
                    separadas = []
                    for d in depois:
                        if not _para_mim(d):
                            continue
                        raiz = d.get("thread_ts") or d["ts"]
                        if (ch, raiz) in marcadas or (ch, d["ts"]) in marcadas or f"{ch}:{raiz}" in seguidas:
                            continue
                        if (self.cache.get(f"th:{ch}:{raiz}") or {}).get("respondida") or _fechamento(d.get("text")):
                            continue
                        separadas.append(d)
                    depois = separadas
                    if not depois:
                        continue
                depois, visto = _depois_de_ver(depois, self.vistos.get(f"aw:{ch}"))
                ult = depois[-1]
                voce.append({"key": f"aw:{ch}", "tipo": r["tipo"], "channel": ch, "thread_ts": None, "root": None,
                             "desde": depois[0]["ts"], "ultima_ts": visto or ult["ts"], "de": ult.get("userName"),
                             "de_id": ult.get("user"), "avatar": ult.get("avatar") or r.get("avatar"),
                             "texto": ult.get("text"), "n": _cobrancas(depois), "contexto": c.get("contexto") or [],
                             "pessoas": sorted({d.get("userName") or "?" for d in depois}),
                             "label": r.get("label"), "titulo": None, "permalink": None, "sobre": c.get("sobre")})
            elif c.get("eu_ultimo") and c.get("minha"):
                mi = c["minha"]
                idade = agora - _f(mi["ts"])
                if _tem_pergunta(mi.get("text")) and SEM_RESPOSTA < idade < SETE_DIAS:
                    outros.append({"key": f"ao:{ch}", "tipo": r["tipo"], "channel": ch, "thread_ts": None,
                                   "ts": mi["ts"], "texto": mi.get("text"), "quem": (r.get("label") or "").lstrip("@"),
                                   "label": r.get("label"), "avatar": r.get("avatar")})

        # 3) as suas perguntas em canais e threads: alguém respondeu?
        vistas, apuradas = set(), set()
        for m in sorted(minhas, key=lambda x: -_f(x["ts"])):
            if m.get("tipo") == "dm":
                continue
            ts = _f(m["ts"])
            txt, raw = sem_citacao(m.get("text") or ""), m.get("raw") or ""
            if not _tem_pergunta(txt) or not (SEM_RESPOSTA < agora - ts < 3 * 86400):
                continue
            if not (m.get("thread_ts") or "<@" in raw):
                continue
            ch, root = m["channel"], m.get("thread_ts") or m["ts"]
            if (ch, root) in vistas or ch in canais_seguidos or f"{ch}:{root}" in seguidas:
                continue
            vistas.add((ch, root))
            if minhas_thread.get((ch, root), 0) > ts and m.get("thread_ts"):
                continue   # você falou de novo depois: a pergunta mais nova é a que conta (já vista acima)
            ck = f"q:{ch}:{root}"
            c = self.cache.get(ck)
            if (not c or c.get("ts") != m["ts"] or agora - c.get("checked", 0) > 1200) and self._pode():
                msgs = self.ler(ch, root, None, 80)
                if msgs is not None:
                    resp = [x for x in msgs if not x.get("eu") and not x.get("bot") and _f(x["ts"]) > ts]
                    c = {"ts": m["ts"], "checked": agora, "respondida": bool(resp)}
                    if not resp and not m.get("thread_ts") and self._pode():
                        # pergunta solta no canal: vale como resposta uma mensagem de quem você marcou,
                        # falando com você e que não seja outra pergunta (o canal pode estar movimentado)
                        marcados = set(re.findall(r"<@([A-Z0-9]+)>", raw)) - {self.me}
                        sol = self.ler(ch, None, m["ts"], 100) or []
                        c["respondida"] = any(x.get("user") in marcados and x.get("mencionaMe")
                                              and not _tem_pergunta(x.get("text")) for x in sol)
                    self.cache[ck] = c
            c = self.cache.get(ck)
            if c and c.get("ts") == m["ts"]:
                apuradas.add((ch, m["ts"]))
            if not c or c.get("ts") != m["ts"] or c.get("respondida"):
                continue
            quem = ", ".join(sorted(set(_NOME_MARCADO.findall(txt)))) or None
            outros.append({"key": f"ao:{ch}:{root}", "tipo": m.get("tipo"), "channel": ch,
                           "thread_ts": m.get("thread_ts") or None, "ts": m["ts"], "texto": txt, "quem": quem,
                           "label": m.get("label"), "permalink": m.get("permalink")})
        # a mesma pergunta pelo grupo (seção 2) e pela thread dela (aqui): vale o que esta seção apurou
        outros = [x for x in outros if x["key"] != f"ao:{x['channel']}" or (x["channel"], x["ts"]) not in apuradas]

        # cache: esquece o que tem mais de 8 dias
        for k in [k for k, v in self.cache.items() if agora - v.get("checked", agora) > 8 * 86400]:
            self.cache.pop(k, None)

        voce.sort(key=lambda x: _f(x["desde"]))
        outros.sort(key=lambda x: _f(x["ts"]))
        hoje0 = dt.datetime.combine(dt.date.fromtimestamp(agora), dt.time()).timestamp()
        return {"voce": voce, "outros": outros, "promessas": promessas(minhas, agora),
                "minhas_hoje": sum(1 for m in minhas if _f(m["ts"]) >= hoje0),
                "lidas": self.lidas, "atualizado": agora}

    # ---- resumos guardados em cache --------------------------------------------------
    def _resumo_thread(self, msgs: list[dict], L: float, root: str) -> dict:
        pessoas = [m for m in msgs if not m.get("bot")]
        ult_eu = max((_f(m["ts"]) for m in pessoas if m.get("eu")), default=0)
        depois = [m for m in pessoas if not m.get("eu") and _f(m["ts"]) > ult_eu]
        pedidos = [m for m in depois if m.get("mencionaMe")]
        # leitura que parou antes do fim (falha numa página, thread enorme) sem chegar à marcação: o que veio é
        # mais antigo que ela, então vale a busca (nem pedidos daqui, nem esconder)
        incompleta = any(m.get("incompleta") for m in msgs)
        chegou = any(_f(m["ts"]) == L for m in msgs)
        if incompleta and not chegou:
            pedidos = []
        respondida = ult_eu >= L or bool(pedidos and pedidos[-1].get("reagi"))
        pai = next((m for m in pessoas if m["ts"] == root), None)
        titulo = (pai.get("text") or "").replace("\n", " ").strip()[:90] if pai and len(pessoas) > 1 else None
        # a leitura chega até a mensagem que marcou você e nela não há pedido de pessoa: foi um app, ou a
        # menção foi apagada ou tirada. Thread longa lida só no fim (a marcação ficou antes): vale a busca.
        coberta = chegou or (not incompleta and any(m["ts"] != root and _f(m["ts"]) <= L for m in msgs))
        return {"L": L, "checked": self.agora, "respondida": respondida, "titulo": titulo,
                "sem_pedido": not respondida and not pedidos and coberta,
                "tem_thread": len(msgs) > 1, "pedidos": [_leve(m) for m in pedidos][-10:],
                "contexto": [_leve(m) for m in pessoas[-8:]]}

    def _resumo_dm(self, msgs: list[dict], latest) -> dict:
        pessoas = [m for m in msgs if not m.get("bot")]
        ult_eu = max((_f(m["ts"]) for m in pessoas if m.get("eu")), default=0)
        depois = [m for m in pessoas if not m.get("eu") and _f(m["ts"]) > ult_eu]
        eu_ultimo = bool(pessoas) and bool(pessoas[-1].get("eu"))
        return {"latest": latest, "checked": self.agora, "eu_ultimo": eu_ultimo,
                "minha": _leve(pessoas[-1]) if eu_ultimo else None,
                "depois": [{**_leve(m), "mencionaMe": m.get("mencionaMe"), "respondi": m.get("respondi"),
                            "paraOutros": bool(_CHAMA.search(m.get("raw") or ""))} for m in depois][-10:],
                "reagi": bool(depois) and bool(depois[-1].get("reagi")), "sobre": _sobre(msgs, depois),
                "contexto": [_leve(m) for m in pessoas[-8:]]}
