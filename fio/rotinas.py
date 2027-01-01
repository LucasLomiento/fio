"""Rotinas: mensagens que a pessoa manda de tempos em tempos para alguém, um canal ou um grupo.

O Fio só lembra. Ele nunca escreve nem envia sozinho: no dia, a pessoa abre a rotina, pede o texto ao
Claude (ou usa o texto pronto), revisa e envia. As contas de data são daqui; a janela só mostra o que
`resumo` calcula."""
from __future__ import annotations

import calendar
import datetime as dt
import json
import os
import re
import time
from uuid import uuid4

from . import idioma, projetos, relatorio
from .idioma import T

CADA = ("uteis", "dia", "semana", "mes")
TIPOS = ("claude", "texto", "lembrete")
MAX_ROTINAS = 100
MAX_MODELOS = 5
MAX_VEZES = 24      # quantas vezes passadas ficam guardadas em cada rotina
VOLTA = 31          # dias para trás em que uma vez não resolvida ainda conta
_MENCAO = re.compile(r"<@([UW][A-Z0-9]+)(?:\|([^>]*))?>")


def _texto(valor, limite):
    return valor.strip()[:limite] if isinstance(valor, str) else ""


def _nomes(valor):
    return [_texto(x, 160) for x in valor if _texto(x, 160)][:10] if isinstance(valor, list) else []


def _destino(o):
    o = o if isinstance(o, dict) else {}
    canal, uid = _texto(o.get("channel"), 64), _texto(o.get("uid"), 64)
    if canal and not re.fullmatch(r"[CDG][A-Z0-9]+", canal):
        canal = ""
    if uid and not re.fullmatch(r"[UW][A-Z0-9]+", uid):
        uid = ""
    if not canal and not uid:
        raise ValueError(T("Escolha para quem é a mensagem."))
    return {"channel": canal or None, "uid": uid or None, "nome": _texto(o.get("nome"), 200) or canal or uid,
            "tipo": o.get("tipo") if o.get("tipo") in ("dm", "canal", "privado", "grupo") else "canal"}


def _repete(o):
    o = o if isinstance(o, dict) else {}
    cada = o.get("cada")
    if cada not in CADA:
        raise ValueError(T("Escolha de quanto em quanto tempo."))
    r = {"cada": cada}
    if cada == "semana":
        dias = sorted({d for d in o.get("dias") or [] if isinstance(d, int) and not isinstance(d, bool) and 0 <= d <= 6})
        if not dias:
            raise ValueError(T("Escolha pelo menos um dia da semana."))
        r["dias"] = dias      # 0 = domingo, como no JavaScript
    if cada == "mes":
        dia = o.get("dia")
        if not isinstance(dia, int) or isinstance(dia, bool) or not 1 <= dia <= 31:
            raise ValueError(T("Escolha o dia do mês."))
        r["dia"] = dia
    return r


def _ts(valor):
    return str(valor) if re.fullmatch(r"\d+(?:\.\d+)?", str(valor or "")) else None


def _mencoes(o):
    """{"Ana Prado": "U0ANA"}: quem os modelos marcam, para a mensagem nova marcar de verdade."""
    return {_texto(n, 120): i for n, i in list(o.items())[:20] if _texto(n, 120)
            and isinstance(i, str) and re.fullmatch(r"[UW][A-Z0-9]+", i)} if isinstance(o, dict) else {}


def _pastas(lista, antes):
    out = []
    for p in lista if isinstance(lista, list) else []:
        if not isinstance(p, str) or not p.strip():
            continue
        original = p
        p = projetos.normal(p)[:1000]
        if not p:
            raise ValueError(T("Não consegui identificar a pasta do WSL. Escolha a pasta na lista ou cole o caminho do Explorador de Arquivos."))
        # a que já estava na rotina pode ter saído do lugar (um disco desligado): só avisa na hora de ler
        if original not in antes and p not in antes and not (os.path.isabs(p) and os.path.isdir(p)):
            raise ValueError(T("Não achei esta pasta no computador: {pasta}", pasta=p))
        if p not in antes and os.path.dirname(p) == p:
            raise ValueError(T("{pasta} é o disco inteiro. Escolha a pasta do projeto.", pasta=p))
        if p not in out:
            out.append(p)
    return out[:projetos.MAX_PASTAS]


def _modelos(lista):
    out = []
    for m in lista if isinstance(lista, list) else []:
        if not isinstance(m, dict) or not _ts(m.get("ts")):
            continue
        texto, arquivos = _texto(m.get("texto"), 4000), _nomes(m.get("arquivos"))
        if (texto or arquivos) and all(x["ts"] != str(m["ts"]) for x in out):
            out.append({"ts": str(m["ts"]), "texto": texto, "arquivos": arquivos,
                        **({"th": _ts(m["th"])} if _ts(m.get("th")) else {}),
                        **({"mencoes": _mencoes(m["mencoes"])} if _mencoes(m.get("mencoes")) else {})})
    return out[:MAX_MODELOS]


def preparar(dados: dict, rotinas: dict, agora: float | None = None) -> dict:
    """Confere o que veio da janela e devolve a rotina pronta para gravar. ValueError com o que falta."""
    agora = agora or time.time()
    rid = dados.get("id")
    antes = rotinas.get(rid) if isinstance(rid, str) else None
    if rid and not antes:
        raise ValueError(T("Esta rotina já foi removida."))
    if not antes and len(rotinas) >= MAX_ROTINAS:
        raise ValueError(T("Você chegou ao limite de rotinas. Apague uma antes de criar outra."))
    nome = _texto(dados.get("nome"), 120)
    if not nome:
        raise ValueError(T("Dê um nome para a rotina."))
    hora = dados.get("hora")
    if not isinstance(hora, str) or not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", hora):
        raise ValueError(T("Confira a hora do lembrete."))
    tipo = dados.get("tipo") if dados.get("tipo") in TIPOS else "claude"
    texto = _texto(dados.get("texto"), 8000)
    if tipo == "texto" and not texto:
        raise ValueError(T("Escreva o texto pronto da mensagem."))
    r = {"id": rid or uuid4().hex[:12], "nome": nome, "destino": _destino(dados.get("destino")),
         "repete": _repete(dados.get("repete")), "hora": hora, "tipo": tipo, "texto": texto,
         "contexto": _texto(dados.get("contexto"), 4000), "modelos": _modelos(dados.get("modelos")),
         "arquivos": bool(dados.get("arquivos")), "quais": _texto(dados.get("quais"), 300),
         "titulo": _titulo(dados.get("titulo")) if tipo != "lembrete" else "",
         "projetos": _pastas(dados.get("projetos"), (antes or {}).get("projetos") or []) if tipo == "claude" else [],
         "fundo": bool(dados.get("fundo")),
         "pausada": bool(antes and antes.get("pausada")), "criada": antes["criada"] if antes else agora,
         "desde": antes["desde"] if antes else agora, "vezes": dict(antes["vezes"]) if antes else {}}
    if antes and antes["repete"] != r["repete"]:
        r["desde"] = agora     # o dia mudou: o que não foi feito no calendário antigo não vira atraso no novo
    return r


def _titulo(valor):
    titulo = " ".join(_texto(valor, 300).split())
    if titulo and len(_sem_marcas(titulo)) < 3:
        raise ValueError(T("Escreva o título que abre a thread, além das pessoas marcadas."))
    return titulo


def valida(r) -> bool:
    """Uma rotina lida do disco que dá para usar (arquivo editado à mão não pode derrubar o ciclo)."""
    try:
        return (isinstance(r["vezes"], dict) and isinstance(r["nome"], str) and _repete(r["repete"]) == r["repete"]
                and bool(_destino(r["destino"])) and float(r["desde"]) >= 0
                and bool(re.fullmatch(r"\d\d:\d\d", r["hora"])))
    except (KeyError, TypeError, ValueError):
        return False


# ---- calendário ------------------------------------------------------------------------------
def cai_em(repete: dict, dia: dt.date) -> bool:
    cada = repete["cada"]
    if cada == "uteis":
        return dia.weekday() < 5
    if cada == "semana":
        return dia.isoweekday() % 7 in repete["dias"]
    if cada == "mes":       # dia 31 num mês de 30 é o último dia
        return dia.day == min(repete["dia"], calendar.monthrange(dia.year, dia.month)[1])
    return True


def vez(r: dict, hoje: dt.date) -> dt.date | None:
    """A vez que está esperando: a mais recente até hoje, se ainda não foi enviada, feita ou pulada.
    As anteriores a ela prescrevem: uma rotina diária parada por uma semana pede só a de hoje."""
    desde = dt.date.fromtimestamp(r["desde"])
    for n in range(VOLTA + 1):
        d = hoje - dt.timedelta(days=n)
        if d < desde:
            return None
        if cai_em(r["repete"], d):
            return None if d.isoformat() in r["vezes"] else d
    return None


def proxima(r: dict, hoje: dt.date) -> dt.date | None:
    for n in range(1, 63):
        d = hoje + dt.timedelta(days=n)
        if cai_em(r["repete"], d) and d.isoformat() not in r["vezes"]:
            return d
    return None


def resumo(r: dict, agora: dt.datetime | None = None) -> dict:
    """A rotina como a janela recebe: com a vez que espera (e se atrasou) e a próxima data."""
    agora = agora or dt.datetime.now()
    v, p = None if r.get("pausada") else vez(r, agora.date()), proxima(r, agora.date())
    return {**r, "vez": v.isoformat() if v else None, "atrasada": bool(v and v < agora.date()),
            "proxima": p.isoformat() if p else None,
            **({"desde_trabalho": desde_quando(r, agora)} if r.get("projetos") else {}),
            **({"titulo_hoje": titulo_do_dia(r["titulo"], agora.date())} if r.get("titulo") else {})}


# ---- o título que abre a thread ----------------------------------------------------------------
def _sem_marcas(texto: str) -> str:
    """O título como ele é comparado: sem as pessoas marcadas, a formatação e a pontuação das pontas."""
    texto = re.sub(r"<[^>]*>|[*_~]", " ", texto or "")
    return " ".join(texto.split()).strip(" ,;:.-–").lower()


def titulo_do_dia(titulo: str, dia: dt.date) -> str:
    """"[Relatório - 2026-12-18] @Ana" vira o de hoje: a data escrita no título acompanha o dia."""
    def curta(m):
        a, b = int(m[1]), int(m[2])
        if not m[3] and max(len(m[1]), len(m[2])) < 2:
            return m[0]        # "parte 1/2" não é data
        mes_antes = b > 12 or (a <= 12 and idioma.atual() == "en")      # 12/22, à moda americana
        x, y = (dia.month, dia.day) if mes_antes else (dia.day, dia.month)
        return f"{x:02}/{y:02}" + (f"/{dia.year if len(m[3]) > 3 else dia.year % 100}" if m[3] else "")
    partes = re.split(r"(<[^>]*>)", titulo)
    for i in range(0, len(partes), 2):
        partes[i] = re.sub(r"\b\d{4}-\d{2}-\d{2}\b", dia.isoformat(), partes[i])
        partes[i] = re.sub(r"(?<![\d/])(\d{1,2})/(\d{1,2})(/\d{4}|/\d{2})?(?![\d/])", curta, partes[i])
    return "".join(partes)


def mesmo_titulo(texto: str, titulo: str) -> bool:
    linha = _sem_marcas((texto or "").strip().split("\n")[0])
    return bool(linha) and linha == _sem_marcas(titulo)


# ---- o que foi feito -----------------------------------------------------------------------------
def _envios(r: dict, agora: dt.datetime):
    """Em ordem de envio. Para agendadas, t é a criação e quando é a previsão de entrega."""
    limite = agora.timestamp()
    envios = []
    for v in r["vezes"].values():
        if not isinstance(v, dict) or v.get("como") not in ("enviada", "agendada", "feita"):
            continue
        try:
            t = float(v.get("quando") if v["como"] == "agendada" else v.get("t"))
        except (TypeError, ValueError, OverflowError):
            continue
        if 0 < t <= limite:
            envios.append((t, v))
    return sorted(envios, key=lambda par: par[0])


def ultimo_envio(r: dict, agora: dt.datetime | None = None) -> dict:
    """A última referência até agora, pelo Fio ou escolhida como modelo."""
    agora = agora or dt.datetime.now()
    feitos = _envios(r, agora)
    feitos.extend((float(m["ts"]), m) for m in r.get("modelos") or [] if 0 < float(m["ts"]) <= agora.timestamp())
    if not feitos:
        return {}
    t, v = max(feitos, key=lambda par: par[0])
    return {"t": t, "ts": v.get("ts"), "th": v.get("th")}


def desde_quando(r: dict, agora: dt.datetime | None = None) -> float:
    """De quando em diante o trabalho entra: do último envio ou, sem um recente, da vez anterior da rotina."""
    agora = agora or dt.datetime.now()
    t = ultimo_envio(r, agora).get("t") or 0
    if agora.timestamp() - VOLTA * 86400 <= t <= agora.timestamp():
        return t
    base = vez(r, agora.date()) or agora.date()
    for n in range(1, VOLTA + 1):
        d = base - dt.timedelta(days=n)
        if cai_em(r["repete"], d):
            return dt.datetime.combine(d, dt.time()).timestamp()
    return agora.timestamp() - 7 * 86400


def marcar(r: dict, data: str, como: str | None, **extra) -> dict:
    """Registra o que aconteceu numa vez (enviada, agendada, feita, pulada). como=None desfaz."""
    if not isinstance(data, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", data):
        raise ValueError(T("Escolha o dia da rotina."))
    vezes = {k: v for k, v in r["vezes"].items() if k != data}
    if como:
        vezes[data] = {"como": como, "t": time.time(), **{k: v for k, v in extra.items() if v}}
    return {**r, "vezes": dict(sorted(vezes.items())[-MAX_VEZES:])}


class RotinasMixin:
    """A parte da ponte: o aviso do dia, as mensagens antigas para escolher e o texto pedido ao Claude."""

    def _avisar_rotinas(self) -> bool:
        agora, d, mudou = dt.datetime.now(), self.store.data, False
        avisados = d.setdefault("avisados", {})
        for r in list((d.get("rotinas") or {}).values()):
            if r.get("pausada"):
                continue
            v = vez(r, agora.date())
            chave = f"rotina:{r['id']}:{v}"
            if v != agora.date() or chave in avisados:
                continue       # a de ontem continua na tela, sem avisar de novo
            h, m = map(int, r["hora"].split(":"))
            marcada = dt.datetime.combine(v, dt.time(h, m))
            if agora < marcada:
                continue
            avisados[chave] = time.time()
            mudou = True
            if marcada.timestamp() >= r["desde"]:     # criada hoje depois da hora: não avisa no mesmo instante
                self._notificar(T("Rotina de hoje: {nome}", nome=r["nome"]),
                                T("Para {nome}. Abra no Fio para preparar a mensagem.", nome=r["destino"]["nome"]),
                                "rotina", abrir="rotina:" + r["id"])
        return mudou

    def rotina_antigas(self, destino: dict, busca: str = "") -> dict:
        """As mensagens que a pessoa já mandou para esse destino, para servirem de modelo. Só leitura."""
        busca = (busca or "").strip()[:120]
        if not self._slack():
            return {"ok": False, "error": T("o Slack não está conectado")}
        try:
            canal = self.canal_da_rotina(destino)
            r = self._call(f"window.__FIO.minhasEm({json.dumps(canal)}, {json.dumps(busca)})", timeout=60) or {}
            self._com_nomes(r.get("itens") or [], "texto")
        except Exception as e:
            return {"ok": False, "error": str(e)[:160]}
        return r if r else {"ok": False, "error": T("sem resposta")}

    def _com_nomes(self, itens: list[dict], campo: str) -> None:
        """<@U0ANA> vira <@U0ANA|Ana Prado>: a janela mostra o nome e a mensagem nova marca a pessoa certa."""
        nomes = self._resolver([re.sub(r"\|[^>]*(?=>)", "", x.get(campo) or "") for x in itens])
        for x in itens:
            x[campo] = _MENCAO.sub(lambda m: f"<@{m[1]}|{nomes.get(m[1]) or m[2]}>" if nomes.get(m[1]) or m[2] else m[0],
                                   x.get(campo) or "")

    def rotina_modelo(self, destino: dict, ts: str, th: str) -> dict:
        """O modelo escolhido foi escrito numa thread: {texto, titulo}. O texto vem de novo porque a busca do Slack
        perde o negrito. O título é a mensagem que abre a thread, só quando é uma linha com data
        ("[Relatório - 2026-12-18] @Ana"): o resto é conversa."""
        nada = {"ok": True, "titulo": "", "texto": ""}
        if not self._slack() or not _ts(ts) or not _ts(th) or not destino.get("channel"):
            return nada
        try:
            r = self._call(f"window.__FIO.chat({json.dumps(destino['channel'])}, {json.dumps(th)}, 60, null, true)", timeout=45) or {}
        except Exception:
            return nada
        textos = {m.get("ts"): (m.get("text") or "").strip() for m in r.get("mensagens") or []}
        titulo = textos.get(th, "")
        if "\n" in titulo or len(titulo) > 250 or not re.search(r"\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}", re.sub(r"<[^>]*>", "", titulo)):
            titulo = ""
        itens = [{"t": titulo}, {"t": textos.get(ts, "")}]
        self._com_nomes(itens, "t")
        return {"ok": True, "titulo": re.sub(r"(?<!\w)[*~]|[*~](?!\w)", "", itens[0]["t"]), "texto": itens[1]["t"]}

    # ---- a thread do dia ----
    def thread_da_rotina(self, r: dict, data: str | None = None) -> dict | None:
        """A thread de hoje com o título da rotina, se alguém já abriu: {ts, de, eu, t}. Só leitura."""
        canal, hoje = r["destino"].get("channel"), dt.date.today()
        if not r.get("titulo") or not canal:
            return None
        if not self._slack():
            raise RuntimeError(T("o Slack não está conectado"))
        try:
            dias = sorted({dt.date.fromisoformat(data) if data else hoje, hoje})
        except ValueError:
            dias = [hoje]
        # Em canais movimentados o título pode ter saído das últimas 60 mensagens.
        alvos = [(titulo_do_dia(r["titulo"], d), dt.datetime.combine(d, dt.time()).timestamp()) for d in dias]
        antes, fim = None, time.monotonic() + 45
        while True:
            falta = fim - time.monotonic()
            if falta <= 0:
                raise RuntimeError(T("Não consegui conferir a thread."))
            res = self._call(f"window.__FIO.chat({json.dumps(canal)}, null, {200 if antes else 60}, {json.dumps(antes)}, true)",
                             timeout=falta) or {}
            msgs = res.get("mensagens")
            if not res.get("ok") or not isinstance(msgs, list):
                raise RuntimeError(str(res.get("error") or T("Não consegui conferir a thread.")))
            for titulo, inicio in alvos:
                for m in msgs:
                    if float(m["ts"]) >= inicio and mesmo_titulo(m.get("text"), titulo):
                        return {"ts": m.get("thread_ts") or m["ts"], "de": m.get("userName"), "eu": bool(m.get("eu")), "t": float(m["ts"])}
            if not res.get("mais"):
                break
            primeiro = min((m["ts"] for m in msgs), key=float, default=None)
            if not primeiro or antes and float(primeiro) >= float(antes):
                raise RuntimeError(T("Não consegui conferir a thread."))
            if float(primeiro) <= alvos[0][1]:
                break
            antes = primeiro
        # O título pode levar alguns segundos para chegar ao histórico. A memória local só
        # evita duplicá-lo, nunca autoriza responder em uma thread que sumiu do canal.
        chave = (canal, r["titulo"], hoje)
        if getattr(self, "_titulos_recentes", {}).get(chave, 0) > time.monotonic():
            raise RuntimeError(T("Não consegui conferir a thread."))
        return None

    def abrir_thread_da_rotina(self, r: dict, data: str | None = None) -> dict:
        """Só publica o título se a tela mostrou que abriria a thread e ela ainda não existe."""
        from .chat import INCERTO, talvez_enviou

        if not r.get("titulo"):
            return {"ok": True, "ts": None}
        try:
            t = self.thread_da_rotina(r, data)
        except Exception as e:
            return {"ok": False, "error": str(e)[:160]}
        if "thread_revisada" not in r or (t or {}).get("ts") != r["thread_revisada"]:
            return {"ok": False, "error": T("A thread mudou. Confira o destino e tente de novo.")}
        if t:
            return {"ok": True, "ts": t["ts"]}
        hoje = dt.date.today()
        if r["titulo_hoje"] != titulo_do_dia(r["titulo"], hoje):
            return {"ok": False, "error": T("O destino mudou. Revise a mensagem antes de enviar.")}
        titulo = _MENCAO.sub(r"<@\1>", r["titulo_hoje"])
        canal = r["destino"]["channel"]
        try:
            p = self._call(f"window.__FIO.post({json.dumps(canal)}, {json.dumps(titulo)}, null)") or {}
        except Exception as e:
            if not talvez_enviou(e):
                return {"ok": False, "error": str(e)[:160]}
            p = {}
        if p and not p.get("ok"):
            return {"ok": False, "error": p.get("error") or T("sem resposta")}
        agora = time.monotonic()
        self._titulos_recentes = {k: t for k, t in getattr(self, "_titulos_recentes", {}).items() if t > agora}
        self._titulos_recentes[canal, r["titulo"], hoje] = agora + 60
        if not _ts(p.get("ts")):
            return {"ok": False, "incerto": True, "error": INCERTO}
        return {"ok": True, "ts": str(p["ts"])}

    # ---- o que foi feito nos projetos ----
    def rotina_conferir(self, rid: str, data: str | None = None, desde: str | None = None) -> dict:
        """Ao abrir a rotina: o que foi feito nas pastas e a thread do dia. Só leitura, sem o Claude."""
        r = (self.store.data.get("rotinas") or {}).get(rid)
        if not r:
            return {"ok": False, "error": T("Esta rotina já foi removida.")}
        saida = {"ok": True, "id": rid, "data": data, "thread": None}
        if r.get("titulo"):
            try:
                saida["thread"] = self.thread_da_rotina(r, data)
            except Exception as e:
                saida["thread_erro"] = str(e)[:160]
        if r.get("projetos"):
            lido = self._feito(r, desde)
            saida.update(desde=lido["desde"], itens=projetos.para_tela(lido), projetos=lido["projetos"],
                         cortados=lido["cortados"], faltam=lido["faltam"], fontes=lido["fontes"])
        return saida

    def _feito(self, r: dict, desde: str | None = None) -> dict:
        inicio = desde_quando(r)
        if desde:
            try:
                inicio = dt.datetime.combine(dt.date.fromisoformat(desde), dt.time()).timestamp()
            except ValueError:
                pass
        modelo = relatorio.da_rotina(r)
        assunto = modelo.titulo.strip("* ") if modelo else ""
        return {**projetos.feito(r["projetos"], inicio, bool(r.get("fundo")), assunto=assunto), "desde": inicio}

    def canal_da_rotina(self, destino: dict) -> str:
        """O id da conversa. Uma pessoa com quem nunca se falou ainda não tem conversa: o Slack cria uma, vazia."""
        if destino.get("channel"):
            return destino["channel"]
        r = self.abrir_dm(destino.get("uid") or "")
        if not r.get("ok") or not r.get("channel"):
            raise ValueError(T("Não consegui abrir a conversa com essa pessoa. Confira se o Slack está conectado."))
        return r["channel"]

    def _mensagens_do_projeto(self, r, desde, vistas):
        """A busca do canal inclui respostas em threads. O título é conferido localmente."""
        destino = r["destino"]
        canal, nome = destino.get("channel"), destino.get("nome", "").lstrip("#")
        if not canal or destino.get("tipo") not in ("canal", "privado") or not re.fullmatch(r"[\w.-]+", nome):
            return []
        modelo = relatorio.da_rotina(r)
        if not modelo:
            return []
        assunto = modelo.titulo.strip("* ")
        if not re.fullmatch(r"[\w ./&+()-]{3,100}", assunto):
            return []
        dia = dt.date.fromtimestamp(desde) - dt.timedelta(days=1)
        filtro = f"in:#{nome} after:{dia.isoformat()}"
        ja = {m.get("ts") for m in vistas}
        novas = []

        def buscar(consulta):
            try:
                res = self._call(f"window.__FIO.buscar({json.dumps(consulta)}, 1, false)", timeout=12) or {}
            except Exception:
                return False
            if not res.get("ok"):
                return False
            for m in res.get("itens") or []:
                ts = _ts(m.get("ts"))
                if m.get("channel") != canal or not ts or ts in ja or float(ts) <= desde:
                    continue
                texto = str(m.get("text") or "")[:2000]
                if not modelo.menciona(texto):
                    continue
                ja.add(ts)
                novas.append({**m, "text": texto})
                if len(novas) == 10:
                    break
            return (res.get("paginas") or 1) > 1

        # Em canais movimentados, procure também pelo início do nome entre as mais antigas.
        # As aspas em torno do título inteiro perdem nomes escritos sem espaços.
        if buscar(filtro) and len(novas) < 10:
            inicio = re.match(r"[^\W_]{3,}", assunto)
            buscar(f"{filtro} {inicio[0]}*" if inicio else f'{filtro} "{assunto}"')
        try:
            novas.sort(key=lambda m: float(m["ts"]))
            return self._preparar(novas, timeout=5) if novas else []
        except Exception:
            return []  # sem busca, as notas e o material selecionado ainda servem

    def rotina_escrever(self, rid: str, notas: str = "", arquivos=None, instrucao: str | None = None,
                        rascunho: str = "", revisao=None, desde: str | None = None, fora=None, incluir=None):
        """Só por clique: o texto desta vez, com o contexto, os modelos, as últimas enviadas e o que foi feito."""
        from . import claude

        r = (self.store.data.get("rotinas") or {}).get(rid)
        if not r:
            return
        k = "r:" + rid
        self._marcar(k, "escrevendo")
        try:
            agora = dt.datetime.now()
            canal, ultimo = r["destino"].get("channel"), ultimo_envio(r, agora)
            conectado = canal and self._slack()
            modelo = None if instrucao else relatorio.da_rotina(r)
            def ler(thread):
                if not conectado:
                    return []
                if modelo:
                    return self._msgs_para_claude(canal, thread, atualizar=True)
                return self._msgs_para_claude(canal, thread)

            recentes = ler(None)
            # as respostas ao último envio dizem o que a outra pessoa já sabe e o que ela ficou de resolver
            thread = ultimo.get("th") or (modelo and ultimo.get("ts"))
            respostas = ler(thread) if thread else []
            enviadas = [v["texto"] for _, v in _envios(r, agora) if v.get("texto")][-3:]
            trabalho = None
            fora = [x for x in fora or [] if isinstance(x, str)]
            if r.get("projetos"):
                lido, fundo = self._feito(r, desde), bool(r.get("fundo"))
                incluir = [x for x in incluir if isinstance(x, str)] if isinstance(incluir, list) else []
                trabalho = {"desde": lido["desde"], "sobre": projetos.sobre(lido, fora), "faltam": lido["faltam"],
                            "feito": projetos.para_claude(lido, fora, fundo, incluir=incluir)}
            elif modelo:
                trabalho = {"desde": desde_quando(r)}
            if conectado and modelo and not fora:
                trabalho["mensagens"] = self._mensagens_do_projeto(r, trabalho["desde"], recentes[-25:] + respostas[-20:])
            res = claude.rotina(self._nome(), r, enviadas, recentes, _texto(notas, 4000), _nomes(arquivos),
                                rascunho or "", instrucao, trabalho, respostas)
            if res.get("texto"):
                mencoes = {n: i for m in r.get("modelos") or [] for n, i in (m.get("mencoes") or {}).items()}
                if not self.store.set_rascunho_item(k, res["texto"], do_claude=True, se_revisao=revisao, mencoes=mencoes):
                    self.store.evento(T("Mantive sua edição mais recente no rascunho."))
            else:
                if res.get("_erro") == "rotina:sem_fatos":
                    erro = T("Não encontrei atualizações ou pendências confirmadas no período. Inclua uma nota em “O que entra desta vez” e tente de novo.")
                else:
                    erro = T("O Claude não conseguiu escrever: {motivo}", motivo=claude.explicar(res.get("_erro") or ""))
                self.store.evento(erro)
                self.emit("__resultado", {"acao": "rotina_escrever", "ok": False, "id": rid, "error": erro})
        finally:
            self._marcar(k, None)
