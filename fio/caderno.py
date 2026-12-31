"""O caderno de cada conversa acompanhada: o que o Claude já sabe dela.

Do que se trata, as decisões e as tarefas, cada uma com um número fixo (T1, T2…),
quem faz, prazo e a mensagem de onde saiu. A cada leitura o Claude recebe o
caderno + umas poucas mensagens já lidas (para entender um "sim, pode") + as
novas, e devolve só o que mudou; o Fio aplica aqui.

Por isso:
- o tamanho de cada leitura não cresce com a idade da conversa;
- uma tarefa só sai da lista quando você marca, quando o Claude aponta a
  mensagem que mostra que foi feita (e dá para desfazer) ou quando passa 30 dias
  sem sinal nenhum e sem prazo pela frente;
- cada tarefa tem dono, o que alimenta o modo líder sem gastar mais Claude.

Desde as REGRAS 2 o caderno anota as tarefas de TODO mundo na conversa (não só as
suas e as da equipe do momento): quem é da equipe se vê na hora de mostrar, pelo
dono. Desde as REGRAS 3 cada leitura confere, uma por uma, as tarefas abertas (o "all
done" do trabalho inteiro fecha as partes dele). Um caderno feito com regras antigas é
relido uma vez (ver bridge._ler_).
"""
from __future__ import annotations

import datetime as dt
import re
import time
from typing import Callable, Optional

from . import itens as partes, segredos

MAX_DECISOES = 15
MAX_FEITAS = 40
MAX_TEXTO = 1000     # caracteres por mensagem no que vai para o Claude
MAX_NOVA = 4000      # mensagem nova longa (resumo de reunião, plano): as tarefas costumam vir no fim
MAX_FOLGA = 100000   # o que as mensagens novas longas podem passar de MAX_TEXTO, somadas, numa leitura
CONTEXTO = 8         # mensagens já lidas que vão junto com as novas
PRIMEIRA = 150       # a primeira leitura (e "Reler do zero") vê até tantas mensagens
FEITAS_NO_CADERNO = 10
ABERTAS_NO_CADERNO = 40   # o Claude vê no máximo tantas abertas (as mais recentes)
PARADA = 30 * 86400       # tarefa aberta sem nenhum sinal há tanto tempo sai do caderno

REGRAS = 5                # versão das regras de leitura (sobe quando o que se anota muda)

TIPOS_MEUS = ("pediram", "prometi", "minha")
# de outra pessoa: "pedi" = você pediu; "outros" = entre outras pessoas ("equipe" = o nome antigo)
TIPOS_OUTROS = ("pedi", "outros", "equipe")

_VAZIAS = set("a o as os um uma de da do das dos e em no na nos nas para pra pro por com que se ao à".split())


def palavras(texto: str) -> set:
    # siglas e números contam ("PR #12", "db/23"): são o que diferencia uma tarefa da outra
    return {w for w in re.findall(r"\w+", (texto or "").lower())
            if w not in _VAZIAS and (len(w) > 1 or w.isdigit())}


def parecidas(a: set, b: set) -> bool:
    """Mesma tarefa com outras palavras? Só quando as palavras de uma estão todas na outra ("Mandar relatório
    pra Aurora" e "Mandar o relatório da Aurora atualizado"). Se cada uma tem palavras que a outra não tem
    ("Aurora" e "Nimbus", "backend" e "frontend"), são tarefas diferentes: uma repetida de vez em quando custa
    menos que uma tarefa perdida. Números diferentes ("PR #12" e "PR #14") nunca são a mesma."""
    if not a or not b:
        return False
    na, nb = {w for w in a if w.isdigit()}, {w for w in b if w.isdigit()}
    if na and nb and na != nb:
        return False
    return a <= b or b <= a


def _tipo_para(dono: str, tipo: str) -> str:
    """O tipo combina com quem faz: suas tarefas são pediram/prometi/minha; de outra pessoa, pedi/outros."""
    tipo = tipo or "minha"
    if dono == "eu":
        return tipo if tipo in TIPOS_MEUS else ("pediram" if tipo == "pedi" else "minha")
    if tipo in TIPOS_MEUS:
        return "pedi" if tipo == "pediram" else "outros"
    return "pedi" if tipo == "pedi" else "outros"


def novo() -> dict:
    return {"assunto": "", "decisoes": [], "tarefas": [], "prox": 1, "atualizado": 0, "leituras": 0, "regras": 0}


def chave_tarefa(k: str, t: dict) -> str:
    return f"tar:{k}:t{t['id']}"


def chave_aguardo(k: str, t: dict) -> str:
    return f"ag:{k}:t{t['id']}"


def feita(k: str, t: dict, feitos: dict) -> bool:
    """Feita pelo Claude (com a mensagem que prova) ou marcada por você."""
    if t.get("status") == "feita":
        return True
    return chave_tarefa(k, t) in feitos or (t.get("tipo") == "pedi" and chave_aguardo(k, t) in feitos)


def _data(ts) -> str:
    try:
        return dt.datetime.fromtimestamp(float(ts)).strftime("%d/%m")
    except Exception:
        return "?"


_DIAS = ("seg", "ter", "qua", "qui", "sex", "sáb", "dom")


def _quando(ts) -> str:
    """Carimbo "seg 14/12/2026 10:00": com o dia da semana e o ano, o Claude acerta "quinta" e "amanhã"."""
    try:
        d = dt.datetime.fromtimestamp(float(ts))
        return f"{_DIAS[d.weekday()]} {d:%d/%m/%Y %H:%M}"
    except Exception:
        return "?"


_PRAZO = re.compile(r"(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?")


def sem_fala(texto: str) -> str:
    """Uma mensagem que é só um arquivo (um áudio, um print) chega ao Claude pelo nome dele. Dito assim, ele não supõe
    que o áudio fala do pedido que veio antes."""
    linhas = [x for x in texto.splitlines() if x.strip()]
    if linhas and all(x.startswith("📎") for x in linhas):
        return texto + " (só o arquivo: o que ele diz não aparece aqui)"
    return texto


def _nomes(t: dict) -> list[str]:
    """O título de agora e, se você o trocou, o que o Claude tinha dado."""
    return [x for x in (t["texto"], t.get("era")) if x]


def _prazo(v) -> Optional[str]:
    """O prazo que o Claude devolveu, como a janela e os avisos entendem: "YYYY-MM-DD" ou "YYYY-MM-DDTHH:MM"
    na hora local (um "…Z" ou "…-03:00" é convertido). O que não é prazo vira None."""
    m = _PRAZO.fullmatch(v.strip()) if isinstance(v, str) else None
    if not m:
        return None
    try:
        if not m.group(2):
            return dt.date.fromisoformat(m.group(1)).isoformat()
        d = dt.datetime.fromisoformat(f"{m.group(1)}T{m.group(2)}{m.group(3) or ''}".replace("Z", "+00:00"))
        if d.tzinfo:
            d = d.astimezone().replace(tzinfo=None)
        return d.strftime("%Y-%m-%dT%H:%M")
    except ValueError:
        return None


def _fim_do_prazo(prazo) -> float:
    """O prazo como instante (só a data: o fim daquele dia); 0 sem prazo."""
    p = _prazo(prazo)
    if not p:
        return 0.0
    if "T" in p:
        return dt.datetime.fromisoformat(p).timestamp()
    return dt.datetime.combine(dt.date.fromisoformat(p), dt.time(23, 59, 59)).timestamp()


_DESC = {"pediram": "pediram a ele", "prometi": "ele prometeu", "minha": "dele", "pedi": "ele pediu",
         "outros": "de outra pessoa", "equipe": "de outra pessoa"}


def texto(cad: dict, k: str, feitos: dict, me_nome: str, zero: bool = False, sem_assunto: bool = False) -> str:
    """O caderno como o Claude lê. zero=True: sem assunto e decisões (vão ser refeitos).
    sem_assunto=True (releitura da conversa inteira): o assunto citava pedidos que não estavam nas tarefas,
    e o Claude achava que já estavam anotados."""
    linhas = []
    if cad.get("assunto") and not zero and not sem_assunto:
        linhas.append("Do que se trata: " + cad["assunto"])
    if cad.get("decisoes") and not zero:
        linhas.append("Decisões:")
        linhas += [f"- {d.get('data', '?')}: {d['texto']}" for d in cad["decisoes"]]
    abertas = [t for t in cad.get("tarefas", []) if not feita(k, t, feitos)]
    feitas = [t for t in cad.get("tarefas", []) if feita(k, t, feitos)]
    if abertas:
        linhas.append("Tarefas abertas:")
        abertas.sort(key=_mexida)
        for t in abertas[-ABERTAS_NO_CADERNO:]:
            dono = "eu" if t.get("dono") == "eu" else t.get("dono") or "?"
            extra = [_DESC.get(t.get("tipo"), t.get("tipo") or "")]
            if t.get("para"):
                extra.append("para " + t["para"])
            if t.get("prazo"):
                extra.append("prazo " + t["prazo"])
            if t.get("bloqueante"):
                extra.append("bloqueante")
            if t.get("projeto"):
                extra.append("projeto " + t["projeto"])
            extra.append("desde " + _data(t.get("criada")))
            if t.get("era"):
                extra.append("ele deu este nome; antes era “" + t["era"] + "”")
            if t.get("incerto"):
                extra.append("incerta: " + t["incerto"])
            if t.get("nao_por"):   # o Desfazer: o Claude sabe que aquela prova não valeu
                extra.append("reaberta por ele: só conta mensagem depois de " + _data(max(float(x) for x in t["nao_por"])))
            linhas.append(f"T{t['id']} · {dono} · {t['texto']} ({', '.join(x for x in extra if x)})")
            for i in t.get("itens") or []:
                nota = " (feita)" if i.get("feito") else ""
                if i.get("nao_por") and not nota:
                    nota = " (reaberta por ele: só conta mensagem depois de " + _data(max(float(x) for x in i["nao_por"])) + ")"
                linhas.append(f"  T{i['id']} · parte de T{t['id']} · {i['texto']}{nota}")
    if feitas:
        linhas.append("Tarefas já feitas (não recrie; o que pedirem a mais sobre uma delas vai em itens_novos):")
        feitas.sort(key=lambda t: t.get("feita_em") or t.get("criada") or 0)
        for t in feitas[-FEITAS_NO_CADERNO:]:
            dono = "eu" if t.get("dono") == "eu" else t.get("dono") or "?"
            ps = "; ".join(i["texto"] for i in t.get("itens") or [])
            linhas.append(f"T{t['id']} · {dono} · {t['texto']}" + (f" (partes: {ps})" if ps else ""))
    return "\n".join(linhas) if linhas else "(vazio: é a primeira leitura desta conversa)"


def _mexida(t: dict) -> float:
    """Último sinal de vida de uma tarefa: criada, alterada pelo Claude ou reaberta por você."""
    return max(float(t.get("criada") or 0), float(t.get("visto") or 0))


def numerar(contexto: list[dict], novas: list[dict]) -> tuple[str, str, dict]:
    """Numera as mensagens (#1, #2…) para o Claude citar de onde tirou cada coisa."""
    mapa: dict[int, dict] = {}
    partes: list[list[str]] = [[], []]
    n, folga = 1, MAX_FOLGA
    for i, grupo in enumerate((contexto, novas)):
        for m in grupo:
            # antes do corte: metade de uma chave já não pareceria chave
            t = sem_fala(segredos.esconder((m.get("text") or "").strip()))
            if i and len(t) > MAX_TEXTO:
                # nova e longa (resumo de reunião, plano): até MAX_NOVA enquanto houver folga; o que passa fica
                # com o começo e o fim, onde costumam estar os próximos passos
                lim = MAX_TEXTO + min(MAX_NOVA - MAX_TEXTO, folga)
                folga -= min(len(t), lim) - MAX_TEXTO
                if len(t) > lim:
                    t = t[:lim - lim // 3] + " …(meio cortado)… " + t[-(lim // 3):]
            elif len(t) > MAX_TEXTO:
                t = t[:MAX_TEXTO] + " …(cortado)"
            t = t.replace("\n", " ⏎ ")   # uma linha por mensagem: um "#2" no meio do texto não imita a numeração
            seta = "↳ " if m.get("thread_ts") else ""
            ed = "(editada) " if m.get("editada") else ""   # já lida e corrigida depois (o prazo novo vale)
            partes[i].append(f"#{n} {seta}[{_quando(m.get('ts'))}] {m.get('userName') or '?'}: {ed}{t}")
            mapa[n] = m
            n += 1
    return "\n".join(partes[0]), "\n".join(partes[1]), mapa


_NUMERADO = re.compile(r"\s*\((?:[^()]*[,;]\s*|(?:mensagem|msg\.?)\s*)?#(\d{1,3})(?:\s*[,;][^()]*)?\)")


def sem_numero(texto, n: Optional[int] = None):
    """Tira do texto a observação com o número interno da mensagem: "Pode criar? (pedido da Ana, #7, sem resposta)".
    "(PR #7)" e "(#7, #12)" ficam: só sai o que fala do pedido ou cita a mensagem n."""
    if not isinstance(texto, str):
        return texto

    def troca(m):
        nosso = re.search(r"pedid|respo|mensage|\bmsg\b", m.group(0), re.I) or m.group(0).strip() == f"(#{n})"
        return "" if nosso else m.group(0)

    return _NUMERADO.sub(troca, texto).strip()


def resolver_dono(nome: str, nomes: dict, me_id: Optional[str], me_nome: str) -> tuple[str, Optional[str]]:
    """'eu' / 'Bia' / 'Bia Nunes' -> (nome para mostrar, id do Slack ou None)."""
    n = (nome or "").strip().lstrip("@").strip()
    nl = n.lower()
    meu = (me_nome or "").lower()
    if not n or nl in ("eu", "mim", "me", "você", "voce") or nl == meu or (meu and nl == meu.split()[0]):
        return "eu", me_id
    if nl in nomes:
        nm, uid = nomes[nl]
    else:
        primeiro = nl.split()[0]
        cands = {v for kk, v in nomes.items() if kk.strip() and kk.split()[0] == primeiro}
        if len(cands) != 1:
            return n, None
        nm, uid = next(iter(cands))
    # o Claude escreveu o seu nome completo ("Lucas Lomiento"): é você
    return ("eu", me_id) if me_id and uid == me_id else (nm, uid)


def _origem(m: Optional[dict]) -> Optional[dict]:
    if not m:
        return None
    # uid: a janela reconhece a sua mensagem pelo id ("Você", "Lembrar se ninguém responder"), não só pelo nome
    return {"ts": m.get("ts"), "de": m.get("userName"), "uid": m.get("user"), "texto": (m.get("text") or "")[:200],
            "permalink": m.get("permalink"), "thread_ts": m.get("thread_ts")}


def aplicar(cad: dict, delta: dict, mapa: dict, k: str, feitos: dict, me_id: Optional[str], me_nome: str,
            nomes: dict, agora: Optional[float] = None, zero: bool = False, relendo: bool = False,
            lidas=(), andamento: Optional[dict] = None) -> dict:
    """Aplica o que o Claude devolveu. relendo: a conversa inteira de novo (as tarefas soltas podem virar partes de um
    trabalho só). lidas: os ts que ele já tinha lido antes. andamento: o que você marcou como fazendo.
    Devolve {"novas": [tarefas], "concluidas": [tarefas], "paradas": n, "reabertas": [tarefas],
    "itens_novos" e "itens_feitos": [(tarefa, item)]}."""
    agora = agora or time.time()
    tarefas = cad.setdefault("tarefas", [])
    por_id = {t["id"]: t for t in tarefas}
    feitos = dict(feitos)   # a tarefa que volta a abrir aqui já conta como aberta até o fim (quem grava é o Store)
    res = {"novas": [], "concluidas": [], "paradas": 0, "reabertas": [], "itens_novos": [], "itens_feitos": []}
    if not isinstance(delta, dict):
        delta = {}

    def itens(campo):
        """Só os itens bem formados (o Claude às vezes devolve um número solto no lugar do objeto)."""
        v = delta.get(campo)
        return [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []

    def msg(n):
        try:
            return mapa.get(int(n))
        except (TypeError, ValueError):
            return None

    if isinstance(delta.get("assunto"), str) and delta["assunto"].strip():
        cad["assunto"] = delta["assunto"].strip()[:600]
    if zero:
        cad["decisoes"] = []
    for d in itens("decisoes_novas"):
        if not isinstance(d.get("texto"), str) or not d["texto"].strip():
            continue
        m = msg(d.get("msg"))
        ts = float(m["ts"]) if m else agora
        if any(parecidas(palavras(d["texto"]), palavras(x["texto"])) for x in cad.get("decisoes", [])):
            continue
        cad.setdefault("decisoes", []).append({"texto": d["texto"].strip()[:240], "data": _data(ts), "ts": ts})
    cad["decisoes"] = sorted(cad.get("decisoes", []), key=lambda x: x.get("ts", 0))[-MAX_DECISOES:]

    # concluídas: só com a mensagem que mostra (e não uma que você já disse que não conta). A lista de conferência
    # (uma linha por tarefa aberta) e, das respostas de antes dela, a das concluídas
    concluidas = [x for x in itens("tarefas_conferidas") if x.get("situacao") == "feita"] + itens("tarefas_concluidas")
    da_parte = {i["id"]: (t, i) for t in tarefas if not feita(k, t, feitos) for i in t.get("itens") or []}

    def provar(t, i, m):
        """Uma parte feita: só com a mensagem que mostra, de depois do pedido e da última que você recusou."""
        pedida = (i.get("origem") or t.get("origem") or {}).get("ts")
        if i.get("feito") or float(m["ts"]) <= max(float(x or 0) for x in [pedida, *(i.get("nao_por") or [])]):
            return
        i.update(feito=agora, fazendo=None, prova=_origem(m))
        i.pop("novo", None)
        res["itens_feitos"].append((t, i))

    for x in concluidas:
        t = por_id.get(x.get("id"))
        m = msg(x.get("msg"))
        if m and x.get("id") in da_parte:
            provar(*da_parte[x["id"]], m)
            continue
        if not t or t.get("status") != "aberta" or not m:
            continue
        if t.get("itens"):   # o trabalho todo pronto marca as partes: quem conclui a tarefa é você
            for i in t["itens"] if not feita(k, t, feitos) else ():
                provar(t, i, m)
            continue
        # reaberta por você: só conta mensagem depois da que você recusou (outra mais antiga do mesmo assunto,
        # como um "QA pronto" antes do "all done", fecharia de novo na leitura seguinte)
        if t.get("nao_por") and float(m["ts"]) <= max(float(x) for x in t["nao_por"]):
            continue
        if (t.get("origem") or {}).get("ts") and float(m["ts"]) <= float(t["origem"]["ts"]):
            continue   # a mensagem do pedido, ou uma de antes, não prova que foi feito
        # feita_em: quando o Fio fechou (a ordem das feitas, o Desfazer e o "não recrie" contam por ele); a hora em
        # que a entrega foi dita está em prova.ts ("entregue 16/12" na página da pessoa)
        t["status"], t["feita_em"], t["prova"] = "feita", agora, _origem(m)
        res["concluidas"].append(t)

    if relendo:
        for x in itens("trabalhos"):
            _juntar(cad, x, k, feitos, andamento or {}, agora)
        tarefas = cad["tarefas"]
        por_id = {t["id"]: t for t in tarefas}

    soltas = []   # a parte de uma tarefa que não existe, ou que é de outra pessoa: entra como tarefa, não se perde
    for x in itens("itens_novos"):
        txt, m, t = partes.limpo(x.get("texto")), msg(x.get("msg")), por_id.get(x.get("tarefa"))
        t = t or next((t for t in tarefas for i in t.get("itens") or [] if i["id"] == x.get("tarefa")), None)
        if not any(len(p) > 2 for p in palavras(txt)):
            continue
        if not t or t.get("dono") != "eu":
            soltas.append({"texto": txt, "msg": x.get("msg"), "dono": t["dono"] if t else "eu",
                           "tipo": t["tipo"] if t else "minha" if m and me_id and m.get("user") == me_id else "pediram"})
            continue
        voltou = feita(k, t, feitos)
        i = _mais_uma(cad, t, txt, m, k, feitos, not m or m["ts"] in lidas, andamento or {}, agora)
        if i:
            if not relendo or voltou:
                i["novo"] = True
                res["itens_novos"].append((t, i))
            if voltou:
                feitos.pop(chave_tarefa(k, t), None)
                res["reabertas"].append(t)

    da_parte = {i["id"]: i for t in tarefas for i in t.get("itens") or []}
    for x in itens("tarefas_alteradas"):
        i = da_parte.get(x.get("id"))
        if i and not i.get("feito") and not i.get("seu") and partes.limpo(x.get("texto")):
            i["texto"] = partes.limpo(x["texto"])
        t = por_id.get(x.get("id"))
        if not t or t.get("status") != "aberta":
            continue
        t["visto"], seu = agora, t.get("seu") or []
        if isinstance(x.get("texto"), str) and x["texto"].strip() and "texto" not in seu:   # o título que você deu fica
            t["texto"] = x["texto"].strip()[:200]
            t.pop("incerto", None)   # a conversa esclareceu
        # o prazo que você pôs só cede a uma mensagem nova, não à conversa relida do começo
        if _prazo(x.get("prazo")) and not (relendo and "prazo" in seu):
            t["prazo"] = _prazo(x["prazo"])
        if isinstance(x.get("dono"), str) and x["dono"].strip():
            antes = t.get("dono")
            t["dono"], t["dono_id"] = resolver_dono(x["dono"], nomes, me_id, me_nome)
            if t["dono"] != antes:
                # mudou de mão: "pedi" que virou seu é "pediram"; o que era seu e passou para alguém é "pedi"/"outros"
                t["tipo"] = _tipo_para(t["dono"], t.get("tipo"))

    # novas: sem repetir o que já está no caderno (aberto, ou feito há pouco), mesmo com outras palavras;
    # com uma feita, só se o texto é o mesmo (a fatura da Aurora feita não esconde a da Nimbus)
    recentes = [t for t in tarefas if t.get("status") == "aberta" or agora - (t.get("feita_em") or 0) < 14 * 86400]

    def repete(w, dono, t):
        if (t.get("dono_id") or t.get("dono")) != dono:
            return False
        return any(palavras(n) == w if feita(k, t, feitos) else parecidas(w, palavras(n)) for n in _nomes(t))

    for x in itens("tarefas_novas") + soltas:
        txt = x.get("texto").strip() if isinstance(x.get("texto"), str) else ""
        w = palavras(txt)
        if not any(len(p) > 2 for p in w):
            continue   # "ok", "isso": não é tarefa
        dono, dono_id = resolver_dono(x.get("dono") if isinstance(x.get("dono"), str) else "eu", nomes, me_id, me_nome)
        tipo = x.get("tipo") or "minha"
        if dono == "eu" and tipo not in TIPOS_MEUS:
            tipo = "minha"
        if dono != "eu" and tipo in TIPOS_MEUS:
            tipo = "outros"
        if tipo not in TIPOS_MEUS + TIPOS_OUTROS or tipo == "equipe":
            tipo = _tipo_para(dono, tipo)
        ja = next((t for t in recentes if repete(w, dono_id or dono, t)), None)
        # as partes são só das suas tarefas: do que é de outra pessoa, cada entrega é uma tarefa
        separadas = _separadas(x.get("itens"), ja) if dono == "eu" else []
        if ja:
            if not feita(k, ja, feitos):
                ja["visto"] = agora   # o Claude listou de novo: a tarefa continua viva
                if separadas and not ja.get("itens"):
                    ja["itens"] = [_numerado(cad, p) for p in separadas]
            continue
        if any(palavras(i["texto"]) == w for t in recentes if t.get("dono") == dono for i in t.get("itens") or []):
            continue   # já é uma parte de um trabalho dele
        m = msg(x.get("msg"))
        t = {"id": cad.get("prox", 1), "texto": txt[:200], "dono": dono, "dono_id": dono_id, "tipo": tipo,
             "prazo": _prazo(x.get("prazo")), "bloqueante": bool(x.get("bloqueante")), "para": x.get("para"),
             "status": "aberta", "criada": float(m["ts"]) if m else agora, "visto": agora, "origem": _origem(m)}
        # das suas notas: de que projeto é, ou os que podem ser (você escolhe na lista)
        nomes_pr = [p.strip()[:60] for p in [x.get("projeto"), *(x["opcoes"] if isinstance(x.get("opcoes"), list) else [])]
                    if isinstance(p, str) and p.strip()]
        if isinstance(x.get("projeto"), str) and x["projeto"].strip():
            t["projeto"] = nomes_pr[0]
        elif len(set(nomes_pr)) > 1:
            t["duvida"] = list(dict.fromkeys(nomes_pr))[:3]
        if dono == "eu" and partes.incerto(x.get("incerto")):
            t["incerto"] = partes.incerto(x["incerto"])
        cad["prox"] = t["id"] + 1
        if separadas:
            t["itens"] = [_numerado(cad, p) for p in separadas]
        tarefas.append(t)
        recentes.append(t)
        res["novas"].append(t)

    # guarda só as últimas feitas; aberta sem sinal nenhum há 30 dias sai (a conversa seguiu em frente),
    # mas não antes do prazo nem nos 30 dias depois dele
    feitas = sorted((t for t in tarefas if feita(k, t, feitos)), key=lambda t: t.get("feita_em") or t.get("criada") or 0)
    fora = {t["id"] for t in feitas[:-MAX_FEITAS]} if len(feitas) > MAX_FEITAS else set()
    paradas = {t["id"] for t in tarefas if not feita(k, t, feitos)
               and agora - max(_mexida(t), _fim_do_prazo(t.get("prazo"))) > PARADA}
    res["paradas"] = len(paradas)
    if fora or paradas:
        cad["tarefas"] = [t for t in tarefas if t["id"] not in fora | paradas]
    cad["atualizado"] = agora
    cad["leituras"] = cad.get("leituras", 0) + 1
    cad["regras"] = REGRAS
    return res


def _numerado(cad: dict, texto: str, **mais) -> dict:
    """Um item novo, com o próximo número do caderno (as partes e as tarefas dividem a numeração)."""
    i = partes.novo(cad.get("prox", 1), texto, **mais)
    cad["prox"] = i["id"] + 1
    return i


def _separadas(v, t: Optional[dict] = None) -> list[str]:
    """As partes que o Claude deu a uma tarefa: sem repetir nem trazer de volta as que você tirou. Uma só não é lista."""
    vistas = [palavras(x["item"]["texto"]) for x in (t or {}).get("tirados") or []]
    out = []
    for txt in map(partes.limpo, v if isinstance(v, list) else []):
        w = palavras(txt)
        if any(len(p) > 2 for p in w) and w not in vistas:
            vistas.append(w)
            out.append(txt)
    return out[:partes.MAX_ITENS] if len(out) > 1 else []


def _mais_uma(cad, t, txt, m, k, feitos, ja_lida, andamento, agora) -> Optional[dict]:
    """Uma parte a mais num trabalho que já está no caderno. O concluído volta a abrir, só com um pedido que o Claude
    não tinha lido ou de depois da conclusão."""
    w, ts, lista = palavras(txt), float(m["ts"]) if m else agora, t.get("itens") or []
    fechada = max(float(t.get("feita_em") or 0), float(feitos.get(chave_tarefa(k, t)) or 0)) if feita(k, t, feitos) else 0
    if fechada and ja_lida and ts <= fechada:
        return None
    if not fechada and not lista and parecidas(w, palavras(t["texto"])):
        return None   # é a própria tarefa
    for i in lista:   # a parte feita só se repete com um pedido novo, de depois dela
        if parecidas(w, palavras(i["texto"])) and (not i.get("feito") or w != palavras(i["texto"]) or ts <= i["feito"]):
            return None
    if len(lista) >= partes.MAX_ITENS or any(
            parecidas(w, palavras(x["item"]["texto"])) and ts <= x["t"] for x in t.get("tirados") or []):
        return None
    if fechada:
        for i in lista:   # você concluiu com partes em aberto: elas não voltam
            i["feito"] = i.get("feito") or fechada
        t["status"], t["feita_em"], t["prova"] = "aberta", None, None
    elif not lista:       # a tarefa simples vira a primeira parte dela mesma
        lista = [_numerado(cad, t["texto"], origem=t.get("origem"), fazendo=andamento.get(chave_tarefa(k, t)))]
    i = _numerado(cad, txt, origem=_origem(m))
    t["itens"], t["visto"] = [*lista, i], agora
    return i


def _juntar(cad, x, k, feitos, andamento, agora):
    """As suas tarefas que são partes do mesmo trabalho viram uma só: x = {id, texto, partes: [{id, texto}]}. id é a que
    fica; a parte com o número de outra leva o estado dela (feita, fazendo). Prazo diferente continua separado."""
    meus = {t["id"]: t for t in cad["tarefas"] if t.get("dono") == "eu"}
    alheias = {t["id"] for t in cad["tarefas"]} - set(meus)
    t = meus.get(x.get("id"))
    if not t or feita(k, t, feitos):
        return
    if t.get("itens"):
        return _partir(cad, t, x.get("partes"))
    prazo, juntas, dadas = t.get("prazo"), [], []
    tirados = [palavras(y["item"]["texto"]) for y in t.get("tirados") or []]
    for p in x["partes"] if isinstance(x.get("partes"), list) else []:
        if not isinstance(p, dict) or p.get("id") in alheias:
            continue
        txt = partes.limpo(p.get("texto"))
        velha = meus.get(p.get("id")) or next((o for o in meus.values() if o is not t and palavras(o["texto"]) == palavras(txt)), None)
        if velha and "texto" in (velha.get("seu") or []):
            txt = velha["texto"]
        txt = txt or (velha or {}).get("texto", "")
        if not palavras(txt) or palavras(txt) in tirados or any(palavras(txt) == palavras(d[0]) for d in dadas):
            continue
        if velha and velha is not t:
            if velha in juntas or velha.get("itens") or (prazo and velha.get("prazo") and velha["prazo"] != prazo):
                continue
            prazo = prazo or velha.get("prazo")
            juntas.append(velha)
        dadas.append((txt, velha))
    if len(dadas) < 2:
        return
    lista = []
    for txt, velha in dadas:
        if not velha or velha is t:
            lista.append(_numerado(cad, txt))
            continue
        i = partes.novo(velha["id"], txt, origem=velha.get("origem"), nao_por=velha.get("nao_por"), prova=velha.get("prova"),
                        fazendo=andamento.get(chave_tarefa(k, velha)))
        if feita(k, velha, feitos):
            i["feito"], i["fazendo"] = float(velha.get("feita_em") or feitos.get(chave_tarefa(k, velha)) or agora), None
        lista.append(i)
    seu = t.get("seu") or []
    t["texto"] = t["texto"] if "texto" in seu else partes.limpo(x.get("texto")) or t["texto"]
    t["prazo"], t["itens"], t["visto"] = t.get("prazo") if "prazo" in seu else prazo, lista, agora
    t["bloqueante"] = any(o.get("bloqueante") for o in [t, *juntas])
    fora = {o["id"] for o in juntas}
    cad["tarefas"] = [o for o in cad["tarefas"] if o["id"] not in fora]


def _partir(cad, t, dadas):
    """Numa lista que já existe a releitura só divide a parte que junta várias coisas ("Migrar o conteúdo (guias, API e
    blog)"), no lugar dela. O que você escreveu e o que já está feito ficam como estão."""
    grupos = {}
    ja = [palavras(i["texto"]) for i in t["itens"]] + [palavras(y["item"]["texto"]) for y in t.get("tirados") or []]
    for p in dadas if isinstance(dadas, list) else []:
        txt = partes.limpo(p.get("texto")) if isinstance(p, dict) else ""
        w = palavras(txt)
        if not any(len(x) > 2 for x in w) or w in ja:
            continue
        i = next((i for i in t["itens"] if i["id"] == p.get("id")), None) or next(
            (i for i in t["itens"] if w < palavras(i["texto"])), None)
        if i and not i.get("feito") and not i.get("seu"):
            ja.append(w)
            grupos.setdefault(i["id"], []).append(txt)
    lista = []
    for i in t["itens"]:
        lista.append(i)
        textos = grupos.get(i["id"], [])
        if len(textos) > 1 and len(t["itens"]) + len(textos) <= partes.MAX_ITENS:
            i["texto"] = textos[0]
            lista += [_numerado(cad, x, origem=i.get("origem"), nao_por=i.get("nao_por")) for x in textos[1:]]
    t["itens"] = lista


def visao(cad: dict, k: str, me_id: Optional[str], base: dict) -> dict:
    """O "analise" que a janela entende: suas tarefas, o que você espera dos outros, decisões, feitas."""
    meus = [t for t in cad.get("tarefas", []) if t.get("dono") == "eu" or (me_id and t.get("dono_id") == me_id)]
    tarefas = [{"id": t["id"], "texto": t["texto"], "prazo": t.get("prazo"), "bloqueante": t.get("bloqueante", False),
                "tipo": t.get("tipo") if t.get("tipo") in TIPOS_MEUS else "minha", "para": t.get("para"),
                "origem": t.get("origem"), **{x: t[x] for x in ("projeto", "duvida", "passo", "incerto") if t.get(x)},
                **({"itens": partes.da_janela(t)} if t.get("itens") else {})}
               for t in meus if t.get("status") == "aberta"]
    aguardando = [{"id": t["id"], "quem": t.get("dono") or "?", "quem_id": t.get("dono_id"), "o_que": t["texto"],
                   "desde": t.get("criada"), "prazo": t.get("prazo"), "origem": t.get("origem")}
                  for t in cad.get("tarefas", []) if t.get("tipo") == "pedi" and t.get("status") == "aberta"]
    # tarefas de outras pessoas (entre elas): quem é da sua equipe a janela vê pelo dono_id
    outros = [{"id": t["id"], "quem": t.get("dono") or "?", "quem_id": t.get("dono_id"), "texto": t["texto"],
               "para": t.get("para"), "prazo": t.get("prazo"), "bloqueante": t.get("bloqueante", False),
               "desde": t.get("criada"), "origem": t.get("origem")}
              for t in cad.get("tarefas", []) if t.get("tipo") in ("outros", "equipe") and t.get("status") == "aberta"
              and not (me_id and t.get("dono_id") == me_id) and t.get("dono") != "eu"]
    feitas = sorted((t for t in cad.get("tarefas", []) if t.get("status") == "feita" and t.get("prova")),
                    key=lambda t: -(t.get("feita_em") or 0))
    feitas = [t for n, t in enumerate(feitas) if n < 8 or t in meus]   # as suas aparecem todas em Concluídas
    return {**base, "tarefas": tarefas, "aguardando_de": aguardando, "outros": outros,
            "feitas": [{"id": t["id"], "texto": t["texto"], "dono": t.get("dono"), "prova": t.get("prova"),
                        "feita_em": t.get("feita_em"), "tipo": t.get("tipo"), "para": t.get("para"), "prazo": t.get("prazo"), "origem": t.get("origem"),
                        **({"projeto": t["projeto"]} if t.get("projeto") else {}),
                        **({"itens": partes.da_janela(t)} if t.get("itens") else {})} for t in feitas],
            "decisoes": (cad.get("decisoes") or [])[-6:], "assunto": cad.get("assunto") or ""}


def migrar(c: dict, k: str, feitos: dict, js_hash: Callable[[str], str], me_id: Optional[str],
           outras: Optional[list] = None) -> Optional[dict]:
    """Conversa lida pelo Fio antigo (análise inteira a cada vez): o que já existia vira o caderno,
    com as marcações de feito que você já tinha feito. outras = [(dicionário, prefixo)] que também
    guardam a chave antiga (adiados "…", avisados "prom:…" / "adiado:…") e passam para a nova."""

    def levar(velho: str, novo_: str):
        if velho in feitos:
            feitos[novo_] = feitos[velho]
        for d, pre in outras or []:
            if pre + velho in d and pre + novo_ not in d:
                d[pre + novo_] = d[pre + velho]

    a = c.get("analise") or {}
    if not a or a.get("_erro"):
        return None
    cad = novo()
    cad["assunto"] = a.get("resumo") or ""
    agora = time.time()
    for t in a.get("tarefas") or []:
        if not (t.get("texto") or "").strip():
            continue
        tid = cad["prox"]; cad["prox"] += 1
        velho = f"tar:{k}:{js_hash(t['texto'])}"
        nt = {"id": tid, "texto": t["texto"], "dono": "eu", "dono_id": me_id, "tipo": t.get("tipo") or "minha",
              "prazo": t.get("prazo"), "bloqueante": bool(t.get("bloqueante")), "para": t.get("para"),
              "status": "aberta", "criada": c.get("atualizado") or agora, "visto": agora, "origem": None}
        levar(velho, chave_tarefa(k, nt))
        cad["tarefas"].append(nt)
    for x in a.get("aguardando_de") or []:
        tid = cad["prox"]; cad["prox"] += 1
        velho = f"ag:{k}:{js_hash((x.get('quem') or '') + '|' + (x.get('o_que') or ''))}"
        nt = {"id": tid, "texto": x.get("o_que") or "?", "dono": x.get("quem") or "?", "dono_id": None, "tipo": "pedi",
              "prazo": None, "bloqueante": False, "para": "eu", "status": "aberta",
              "criada": c.get("atualizado") or agora, "visto": agora, "origem": None}
        levar(velho, chave_aguardo(k, nt))
        cad["tarefas"].append(nt)
    return cad
