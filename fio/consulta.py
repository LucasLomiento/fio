"""Pedir ao Claude: perguntas sobre qualquer coisa do Slack e pedidos ao Fio. Só por clique. O Claude não mexe em nada:
ele diz o que procurar, o Fio faz a busca (a mesma do Slack, só o que você pode ver) e devolve as mensagens achadas; em
até três passos ele responde, com o número das mensagens em que se baseou. O que ele propõe fazer é conferido em
fio/acoes.py e espera o seu clique num cartão. A pergunta e a resposta não são gravadas."""
from __future__ import annotations

import json
import re
import threading
import time

from . import acoes, claude, itens, projetos
from .idioma import T

PASSOS = 3            # quantas vezes o Claude é chamado por pergunta, no máximo (a última só responde)
MAX_BUSCAS = 3        # por passo
MAX_ABRIR = 3         # threads por passo
MAX_TEXTO = 700       # de cada mensagem
MAX_ACHADOS = 60_000  # letras de mensagens por pergunta
MAX_SABE = 14_000     # letras do que o Fio já sabe
# só quando o pedido fala de projeto ou relatório vão os nomes das pastas do computador
_FALA_DE_PROJETO = re.compile(r"projet|proyect|project|pasta|folder|carpeta|relat[óo]rio|report|informe|reporte", re.I)


def _curto(t, n: int) -> str:
    t = " ".join(str(t or "").split())
    return t if len(t) <= n else t[:n - 1].rstrip() + "…"


class Fontes:
    """As mensagens e conversas que o Claude pode citar, numeradas na ordem em que apareceram."""

    def __init__(self, eu: str | None = None):
        self.eu = eu
        self.itens: list[dict] = []
        self.linhas: list[str] = []
        self._vistas: set = set()
        self.letras = 0

    def incluir(self, linha: str, **fonte) -> int:
        self.itens.append(fonte)
        self.linhas.append(f"[{len(self.itens)}] {linha}")
        return len(self.itens)

    def mensagem(self, m: dict, onde: dict) -> bool:
        ch, ts = onde.get("channel"), str(m.get("ts") or "")
        inteiro = str(m.get("text") or "").strip()
        meu = bool(self.eu) and m.get("user") == self.eu
        # nas suas, as quebras de linha mostram o formato (o modelo de uma rotina)
        texto = _curto(inteiro.replace("\n", " ⏎ ") if meu else inteiro, MAX_TEXTO)
        if not ch or not ts or not texto or (ch, ts) in self._vistas or self.letras > MAX_ACHADOS:
            return False
        self._vistas.add((ch, ts))
        th = m.get("thread_ts") if m.get("thread_ts") != ts else None
        linha = (f"{claude.quando_msg(ts)} · {onde.get('label') or '?'}{' (numa thread)' if th else ''} · "
                 f"{m.get('userName') or '?'}: {texto}")
        self.letras += len(linha)
        self.incluir(linha, channel=ch, ts=ts, thread_ts=th, label=onde.get("label"), tipo=onde.get("tipo"),
                     userName=m.get("userName"), user=m.get("user"), avatar=m.get("avatar"), texto=_curto(inteiro, 240),
                     inteiro=inteiro[:4000])
        return True


def citadas(texto: str, fontes: list[dict]) -> tuple[str, list[dict]]:
    """"[12] … [4, 12]" vira "[1] … [2][1]", com as fontes na ordem em que aparecem. Número que não existe some."""
    ordem: list[int] = []

    def troca(m):
        saida = ""
        for n in (int(x) for x in re.findall(r"\d+", m.group(1))):
            if 1 <= n <= len(fontes):
                if n not in ordem:
                    ordem.append(n)
                saida += f"[{ordem.index(n) + 1}]"
        return saida

    novo = re.sub(r"\[(\d{1,4}(?:\s*[,;]\s*\d{1,4})*)\](?!\()", troca, texto or "")
    novo = re.sub(r"[ \t]+([.,;:!?])", r"\1", novo).strip()
    return novo, [{**{k: v for k, v in fontes[n - 1].items() if k != "inteiro"}, "n": i + 1} for i, n in enumerate(ordem)]


class ConsultaMixin:
    _consulta = None      # a pergunta que está valendo (uma nova, ou "Parar", encerra a anterior entre um passo e outro)

    def parar_consulta(self, cid=None):
        if cid is None or cid == self._consulta:
            self._consulta = None

    def consultar(self, cid, pergunta: str, historico=None, itens=None):
        """Roda numa thread do app. Vai contando à janela o que está fazendo: __consulta({id, fase, buscas}).
        itens: as pendências como a janela mostra, para o Claude poder dizer quais adiar ou fechar."""
        pergunta = (pergunta or "").strip()[:2000]
        if not pergunta:
            return
        self._consulta = cid

        def avisar(**x):
            if self._consulta == cid:
                self.emit("__consulta", {"id": cid, **x})

        try:
            self._consultar(cid, pergunta, historico or [], itens or [], avisar)
        except Exception as e:
            print("consulta:", type(e).__name__, str(e)[:200])
            avisar(ok=False, error=T("Não consegui responder agora. Tente de novo."))

    def _quadro(self, pergunta: str, itens: list) -> acoes.Quadro:
        pastas = [p["pasta"] for p in projetos.conhecidas()[:25]] if _FALA_DE_PROJETO.search(pergunta) else []
        dia = self.store.config().get("expediente") or [9]
        return acoes.Quadro(itens, self.store.data.get("rotinas") or {}, int(dia[0]) if isinstance(dia[0], (int, float)) else 9, pastas)

    def _propostas(self, quadro: acoes.Quadro, cruas, fontes: Fontes) -> tuple[list[dict], list[str]]:
        d = self.store.snapshot()
        return acoes.Conferente(quadro, d.get("recentes") or [], self._nomes_das_pessoas(d), fontes.eu or "", fontes.itens,
                                d.get("seguidas") or {}).tudo(cruas)

    def _consultar(self, cid, pergunta: str, historico: list, itens: list, avisar):
        fontes = Fontes((self.store.data.get("me") or {}).get("userId"))
        quadro = self._quadro(" ".join([pergunta] + [str(h.get("q") or "") for h in historico[-1:] if isinstance(h, dict)]), itens)
        sabe = self._o_que_o_fio_sabe(fontes)
        n_sabe = len(fontes.linhas)
        com_slack = self._slack()
        feitas: list[dict] = []
        for passo in range(PASSOS):
            ultima = passo == PASSOS - 1 or not com_slack
            avisar(fase="escrevendo" if passo and ultima else "pensando")
            r = claude.consultar(self._nome(), pergunta, historico[-4:], self._pessoas_e_canais() if not ultima else "",
                                 sabe, fontes.linhas[n_sabe:], feitas, ultima, com_slack, quadro.texto())
            if self._consulta != cid:
                return
            if r.get("_erro"):
                avisar(ok=False, error=T("Não consegui responder agora: {motivo}.", motivo=claude.explicar(r["_erro"])))
                return
            buscas = [b for b in (r.get("buscas") or []) if isinstance(b, dict) and str(b.get("q") or "").strip()]
            abrir = [n for n in (r.get("abrir") or []) if isinstance(n, int) and 0 < n <= len(fontes.itens)]
            if ultima or r.get("resposta") or not (buscas or abrir):
                texto, usadas = citadas(r.get("resposta") or "", fontes.itens)
                prontas, avisos = self._propostas(quadro, r.get("acoes"), fontes)
                texto = "\n\n".join(x for x in [texto, *avisos] if x)
                avisar(ok=True, texto=texto or ("" if prontas else T("Não encontrei nada sobre isso no Slack.")), fontes=usadas,
                       buscas=[b["q"] for b in feitas if b.get("q")], acoes=prontas)
                return
            ja = {b.get("q") for b in feitas}
            for b in buscas[:MAX_BUSCAS]:
                q = str(b["q"]).strip()[:200]
                if q not in ja and self._consulta == cid:
                    ja.add(q)
                    avisar(fase="buscando", q=q)
                    feitas.append(self._buscar_para(q, b.get("ordem") == "relevantes", fontes))
            for n in abrir[:MAX_ABRIR]:
                if self._consulta == cid:
                    f = fontes.itens[n - 1]
                    avisar(fase="lendo", onde=f.get("label") or "")
                    feitas.append(self._abrir_para(n, f, fontes))
            if self._consulta != cid:
                return

    def _buscar_para(self, q: str, relevantes: bool, fontes: Fontes) -> dict:
        try:
            r = self._call(f"window.__FIO.buscar({json.dumps(q)}, 1, {json.dumps(relevantes)})", timeout=45) or {}
        except Exception as e:
            r = {"ok": False, "error": str(e)[:120]}
        if not r.get("ok"):
            return {"q": q, "nota": "a busca falhou"}
        itens = self._preparar(r.get("itens") or [])[:25]
        novas = sum(fontes.mensagem(m, m) for m in itens)
        return {"q": q, "nota": f"{r.get('total') or len(itens)} resultados, {novas} mensagens novas abaixo"}

    def _abrir_para(self, n: int, f: dict, fontes: Fontes) -> dict:
        raiz = f.get("thread_ts") or f.get("ts")
        nota = {"q": "", "nota": f"li a conversa da mensagem [{n}]"}
        try:
            r = self._call(f"window.__FIO.ler({json.dumps(f['channel'])}, {json.dumps(raiz)}, null, 40)", timeout=45) or {}
        except Exception:
            r = {}
        if not r.get("ok"):
            return {**nota, "nota": f"não consegui ler a conversa da mensagem [{n}]"}
        for m in self._preparar(r.get("messages") or []):
            if str(m.get("ts")) != str(raiz):
                m = {**m, "thread_ts": raiz}
            fontes.mensagem(m, f)
        return nota

    # ---- o que entra antes de buscar -------------------------------------------------
    def _nomes_das_pessoas(self, d: dict) -> dict:
        pessoas = {u["id"]: u["nome"] for u in d.get("equipe") or [] if u.get("id")}
        for r in d.get("recentes") or []:
            if r.get("tipo") == "dm" and r.get("user"):
                pessoas.setdefault(r["user"], str(r.get("label") or "").lstrip("@"))
        for u in self._usuarios or []:
            pessoas.setdefault(u["id"], u.get("nome"))
        return pessoas

    def _pessoas_e_canais(self) -> str:
        """Nomes e ids para o Claude montar a busca (from:<@U…>, in:#canal)."""
        d = self.store.snapshot()
        pessoas = self._nomes_das_pessoas(d)
        canais = [r["label"] for r in d.get("recentes") or [] if r.get("tipo") in ("canal", "privado") and r.get("label")]
        return ("Pessoas: " + ", ".join(f"{n} <@{i}>" for i, n in list(pessoas.items())[:150] if n) +
                "\nCanais: " + ", ".join(canais[:120]))

    def _o_que_o_fio_sabe(self, fontes: Fontes) -> str:
        """As conversas acompanhadas (resumo e tarefas abertas), os pedidos sem resposta e as tarefas anotadas."""
        d = self.store.snapshot()
        feitos = d.get("feitos") or {}

        def prazo(x):
            return f" (prazo {x['prazo']})" if x.get("prazo") else ""

        def pediu(x):
            o = x.get("origem") or {}
            return f", de {o['de']} em {claude.quando_msg(o.get('ts'))}" if o.get("de") else ""

        cabe = MAX_SABE
        for k, c in sorted((d.get("seguidas") or {}).items(), key=lambda kc: -float(kc[1].get("last_ts") or 0)):
            a = c.get("analise") or {}
            if not a or cabe <= 0:
                continue
            partes = [_curto(a.get("resumo"), 500)]
            pedido = (c.get("esperando") or {}).get("texto") or (a.get("pendente_resposta") and a.get("pergunta"))
            if pedido:
                partes.append("Esperam resposta dele: " + _curto(pedido, 200))
            minhas = [t for t in a.get("tarefas") or [] if f"tar:{k}:t{t.get('id')}" not in feitos]
            if minhas:
                partes.append("Tarefas dele: " + "; ".join(_curto(t["texto"], 160) + _curto(itens.em_texto(t), 500) + prazo(t) + pediu(t) for t in minhas[:12]))
            espera = [t for t in a.get("aguardando_de") or [] if f"ag:{k}:t{t.get('id')}" not in feitos]
            if espera:
                partes.append("Ele espera: " + "; ".join(f"{t.get('quem')}: {_curto(t.get('o_que'), 140)}{prazo(t)}" for t in espera[:8]))
            outros = [t for t in a.get("outros") or [] if f"tar:{k}:t{t.get('id')}" not in feitos]
            if outros:
                partes.append("De outras pessoas: " + "; ".join(f"{t.get('quem')}: {_curto(t.get('texto'), 140)}{prazo(t)}" for t in outros[:8]))
            nome = c.get("name") or k
            titulo = a.get("titulo") or c.get("titulo")
            ultima = (c.get("mensagens") or [{}])[-1]
            linha = f"Conversa acompanhada {nome}{' › ' + titulo if titulo else ''} (última mensagem {claude.quando_msg(ultima.get('ts'))}): " + " ".join(partes)
            cabe -= len(linha)
            fontes.incluir(linha, channel=c.get("channel") or k.split(":")[0], ts=None, thread_ts=c.get("thread_ts"),
                           label=nome, tipo=None, userName=None, user=None, avatar=None, texto=titulo or _curto(a.get("resumo"), 140))
        pend = d.get("pendencias") or {}
        for x in (pend.get("voce") or [])[:30]:
            ts = str(x.get("ultima_ts") or x.get("ts") or "")
            if f"ok:{x.get('key')}:{ts}" in feitos or not x.get("channel"):
                continue
            fontes.incluir(f"Sem resposta dele: {x.get('de') or '?'} em {x.get('label') or '?'}, {claude.quando_msg(ts)}: {_curto(x.get('texto'), 260)}",
                           channel=x["channel"], ts=ts or None, thread_ts=x.get("thread_ts"), label=x.get("label"), tipo=x.get("tipo"),
                           userName=x.get("de"), user=x.get("de_id"), avatar=x.get("avatar"), texto=_curto(x.get("texto"), 240))
        soltas = [t for key, t in (d.get("pessoais") or {}).items() if key not in feitos]
        extra = "\n".join("Tarefa que ele anotou: " + _curto(t.get("texto"), 200) + _curto(itens.em_texto(t), 500) + prazo(t) for t in soltas[:30])
        return "\n".join(x for x in ["\n".join(fontes.linhas), extra] if x)
