"""Perguntas sobre o Slack e pedidos ao Fio, só por clique. O esforço varia no modelo.
As somas explícitas usam o conferente de fontes. Toda proposta exige confirmação."""
from __future__ import annotations

import json
import re
import unicodedata

from . import acoes, claude, itens, projetos, segredos, sessoes
from .idioma import T

PASSOS = 3            # chamadas ao agente por pergunta, no máximo (a última só responde)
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


def _termos(nome):
    """O mesmo termo em 'Órbita', '#proj-orbita' e 'orbita_dev'."""
    t = unicodedata.normalize("NFD", str(nome or "").casefold())
    return set(re.findall(r"[^\W_]{2,}", "".join(c for c in t if not unicodedata.combining(c))))


_COMUNS = set("os as de da das do dos em na nas no nos ao aos com que por para sobre projeto canal"
              " the of to in on and for from with project channel el la los las del con en proyecto".split())


class Fontes:
    """As mensagens e conversas que o agente pode citar, numeradas na ordem em que apareceram."""

    def __init__(self, eu: str | None = None, *, max_texto=MAX_TEXTO, max_achados=MAX_ACHADOS):
        self.eu = eu
        self.itens: list[dict] = []
        self.linhas: list[str] = []
        self._vistas: set = set()
        self._threads: dict[tuple, int] = {}
        self.letras = 0
        self.max_texto, self.max_achados = max_texto, max_achados
        self.cortes = 0

    def incluir(self, linha: str, **fonte) -> int:
        self.itens.append(fonte)
        self.linhas.append(f"[{len(self.itens)}] {linha}")
        return len(self.itens)

    def mensagem(self, m: dict, onde: dict) -> bool:
        ch, ts = onde.get("channel"), str(m.get("ts") or "")
        inteiro = str(m.get("text") or "").strip()
        if not ch or not ts or not inteiro or (ch, ts) in self._vistas:
            return False
        if self.letras >= self.max_achados:
            self.cortes += 1
            return False
        # O segredo inteiro deve passar pelo filtro antes de um eventual corte no meio do valor.
        seguro = segredos.esconder(inteiro)
        meu = bool(self.eu) and m.get("user") == self.eu
        pesquisa = self.max_texto > MAX_TEXTO
        texto = " ".join((seguro.replace("\n", " ⏎ ") if meu or pesquisa else seguro).split())
        if len(texto) > self.max_texto:
            self.cortes += 1
            # A conclusão ou uma correção costuma ficar no fim de uma mensagem longa.
            fim = self.max_texto // 3
            texto = texto[:self.max_texto - fim - 1].rstrip() + "…" + (texto[-fim:] if fim else "")
        self._vistas.add((ch, ts))
        th = m.get("thread_ts") if m.get("thread_ts") != ts else None
        # Buscas diferentes podem trazer a raiz e as respostas em qualquer ordem, misturadas
        # a outras threads do mesmo canal. Relacione-as pelo número da primeira fonte vista.
        primeira = self._threads.setdefault((ch, th or ts), len(self.itens) + 1)
        if primeira <= len(self.itens):
            onde_thread = f" (mesma thread de [{primeira}])" if th else f" (início da thread de [{primeira}])"
        else:
            onde_thread = " (numa thread)" if th else " (tem respostas)" if m.get("reply_count") else ""
        linha = (f"{claude.quando_msg(ts)} · {onde.get('label') or '?'}{onde_thread} · "
                 f"{m.get('userName') or '?'}: {texto}")
        self.letras += len(linha)
        self.incluir(linha, channel=ch, ts=ts, thread_ts=th, label=onde.get("label"), tipo=onde.get("tipo"),
                     userName=m.get("userName"), user=m.get("user"), avatar=m.get("avatar"),
                     texto=_curto(seguro, 240), inteiro=texto if pesquisa else inteiro[:4000])
        return True


_CITACAO = re.compile(r"\[(\d{1,4}(?:\s*[,;]\s*\d{1,4})*)\](?!\()")


def citadas(texto: str, fontes: list[dict], *, ignorar_ate=0) -> tuple[str, list[dict]]:
    """"[12] … [4, 12]" vira "[1] … [2][1]", com as fontes na ordem em que aparecem. Número que não existe some."""
    ordem: list[int] = []

    def troca(m):
        saida = ""
        for n in (int(x) for x in re.findall(r"\d+", m.group(1))):
            if ignorar_ate < n <= len(fontes):
                if n not in ordem:
                    ordem.append(n)
                saida += f"[{ordem.index(n) + 1}]"
        return saida

    novo = _CITACAO.sub(troca, texto or "")
    novo = re.sub(r"[ \t]+([.,;:!?])", r"\1", novo).strip()
    return novo, [{**{k: v for k, v in fontes[n - 1].items() if k != "inteiro"}, "n": i + 1} for i, n in enumerate(ordem)]


class ConsultaMixin:
    _consulta = None      # só para pedidos sem identificador de conversa

    def parar_consulta(self, cid=None):
        if cid is None or cid == self._consulta:
            self._consulta = None
        for chat in list(getattr(self, "_chats_consulta", {}).values()):
            chat.encerrar_pedido(cid)

    def agente_mudou(self):
        # A aba fechada também recebe o fim do pedido, mesmo que a pessoa volte ao modelo anterior.
        for chat in list(getattr(self, "_chats_consulta", {}).values()):
            if claude.mudou_destino_perguntas(chat.agente):
                cid = chat.encerrar_pedido()
                if cid:
                    self.emit("__consulta", {"id": cid, "ok": False, "error": T("O agente ou o modelo mudou durante a pesquisa.")})

    def limpar_consulta(self, conversa=None):
        chats = getattr(self, "_chats_consulta", {})
        for chave in list(chats):
            if conversa is None or conversa == chave:
                chats.pop(chave).fechar()

    def iniciar_consulta(self, cid, conversa):
        """Registra na ordem dos cliques, antes de despachar a leitura em segundo plano."""
        if not isinstance(conversa, str) or not conversa or len(conversa) > 100:
            return None
        if not hasattr(self, "_chats_consulta"):
            self._chats_consulta = {}
        chats = self._chats_consulta
        me = self.store.data.get("me") or {}
        conta = me.get("teamId"), me.get("userId")
        chat = chats.pop(conversa, None)
        if chat and (claude.mudou_destino_perguntas(chat.agente) or chat.conta != conta):
            chat.fechar()
            chat = None
        # Uma janela e uma tela dentro do Slack. Uma recarga descarta a mais antiga.
        if len(chats) >= 2:
            chats.pop(next(iter(chats))).fechar()
        chats[conversa] = chat = chat or sessoes.Conversa(conversa, conta)
        return chat.pedido(cid)

    def consultar(self, cid, pergunta: str, historico=None, itens=None, sessao=None):
        """Roda numa thread do app. Vai contando à janela o que está fazendo: __consulta({id, fase, buscas}).
        itens: as pendências como a janela mostra, para o Claude poder dizer quais adiar ou fechar."""
        pergunta = (pergunta or "").strip()[:2000]
        if not pergunta:
            return
        if sessao is None:
            self._consulta = cid
        elif sessao.cancelado():
            return

        from .pesquisa import Pesquisa, unidade_pedida
        unidade = unidade_pedida(pergunta)

        def avisar(**x):
            if sessao:
                if sessao.cancelado():
                    return
                if x.get("ok"):
                    sessao.registrar(pergunta, x.get("texto"), bool(unidade))
                if "ok" in x and sessao.conversa.encerrar_pedido(cid) != cid:
                    return
            elif self._consulta != cid:
                return
            self.emit("__consulta", {"id": cid, **x})

        try:
            if unidade:
                Pesquisa(self, cid, avisar, unidade, sessao).rodar(pergunta, historico or [])
            else:
                self._consultar(cid, pergunta, historico or [], itens or [], avisar, sessao)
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

    def _consultar(self, cid, pergunta: str, historico: list, itens: list, avisar, sessao=None):
        fontes = Fontes((self.store.data.get("me") or {}).get("userId"))
        contexto = " ".join([pergunta] + [str(h.get("q") or "")[:600] for h in historico[-1:] if isinstance(h, dict)])
        quadro = self._quadro(contexto, itens)
        sabe = self._o_que_o_fio_sabe(fontes, contexto)
        com_slack = self._slack()
        diretorio = self._pessoas_e_canais(contexto) if com_slack else ""
        feitas: list[dict] = []
        consultas, lidas = set(), set()
        pediu_correcao = False
        locais = enviadas = len(fontes.linhas)

        def cancelado():
            return sessao.cancelado() if sessao else self._consulta != cid

        opcoes = {"sessao": sessao} if sessao else {}
        for passo in range(PASSOS):
            ultima = passo == PASSOS - 1 or not com_slack or fontes.letras >= MAX_ACHADOS
            avisar(fase="escrevendo" if passo and ultima else "pensando")
            r = claude.consultar(self._nome(), pergunta, historico[-4:], diretorio if not ultima else "",
                                 sabe, fontes.linhas[enviadas:], feitas, ultima, com_slack, quadro.texto(), **opcoes)
            if sessao:
                enviadas = len(fontes.linhas)
            if cancelado():
                return
            if r.get("_erro"):
                avisar(ok=False, error=T("Não consegui responder agora: {motivo}.", motivo=claude.explicar(r["_erro"])))
                return
            buscas = [b for b in (r.get("buscas") or []) if isinstance(b, dict) and isinstance(b.get("q"), str) and b["q"].strip()]
            abrir = [n for n in (r.get("abrir") or []) if type(n) is int and 0 < n <= len(fontes.itens)]
            # Alguns modelos antecipam a resposta junto com a busca. Confira antes de exibir a conclusão.
            if ultima or not (buscas or abrir):
                resposta = r.get("resposta") or ""
                texto, usadas = citadas(resposta, fontes.itens)
                prontas, avisos = self._propostas(quadro, r.get("acoes"), fontes)
                invalida = not usadas and _CITACAO.search(resposta)
                sem_mensagem = len(fontes.itens) > locais and not any(f.get("ts") for f in usadas)
                if resposta and not prontas and (invalida or sem_mensagem):
                    if not ultima and not pediu_correcao:
                        pediu_correcao = True
                        feitas.append({"nota": "Faltou uma fonte válida. Cite a mensagem original [n] desta pergunta."
                                       " Se precisar apontar uma lacuna, cite o que encontrou e diga o que não pôde confirmar."})
                        continue
                    if invalida:
                        avisar(ok=False, error=T("A pesquisa terminou sem uma resposta com fontes."))
                        return
                # Se a verificação também falhou, não exiba uma conclusão sem a mensagem que a sustenta.
                if sem_mensagem and not prontas and not avisos:
                    texto, usadas = T("Não consegui confirmar isso nas mensagens encontradas."), []
                texto = "\n\n".join(x for x in [texto, *avisos] if x)
                avisar(ok=True, texto=texto or ("" if prontas else T("Não encontrei nada sobre isso no Slack.")), fontes=usadas,
                       buscas=[b["q"] for b in feitas if b.get("q")], acoes=prontas)
                return
            # Junto com a busca, leia o desfecho do primeiro resultado se ele for parte de uma thread.
            # Isso evita gastar uma chamada ao modelo só para pedir as respostas.
            sugeridas = []
            for b in buscas[:MAX_BUSCAS]:
                if cancelado():
                    return
                if fontes.letras >= MAX_ACHADOS:
                    break
                q = " ".join(b["q"].split())[:200]
                if q.casefold() in consultas:
                    continue
                consultas.add(q.casefold())
                avisar(fase="buscando", q=q)
                feitas.append(self._buscar_para(q, b.get("ordem") == "relevantes", fontes, sugeridas))
            limite = len(lidas) + MAX_ABRIR
            for n in abrir + sugeridas:
                if cancelado() or len(lidas) >= limite or fontes.letras >= MAX_ACHADOS:
                    break
                f = fontes.itens[n - 1]
                chave = (f.get("channel"), f.get("thread_ts") or f.get("ts"))
                if not chave[0] or chave in lidas:
                    continue
                lidas.add(chave)
                avisar(fase="lendo", onde=f.get("label") or "")
                feitas.append(self._abrir_para(n, f, fontes))
            if cancelado():
                return

    def _buscar_para(self, q: str, relevantes: bool, fontes: Fontes, sugeridas: list) -> dict:
        try:
            r = self._call(f"window.__FIO.buscar({json.dumps(q)}, 1, {json.dumps(relevantes)})", timeout=45) or {}
        except Exception as e:
            r = {"ok": False, "error": str(e)[:120]}
        if not r.get("ok"):
            return {"q": q, "nota": "a busca falhou"}
        antes = len(fontes.itens)
        itens = self._preparar(r.get("itens") or [])
        for i, m in enumerate(itens):
            if fontes.mensagem(m, m) and i == 0 and (m.get("thread_ts") or m.get("reply_count")):
                sugeridas.append(len(fontes.itens))
        total = int(r.get("total") or len(itens))
        nota = f"{total} resultados, {len(fontes.itens) - antes} mensagens novas"
        if total > len(itens) or fontes.letras >= MAX_ACHADOS:
            nota += ", leitura parcial"
        return {"q": q, "nota": nota}

    def _abrir_para(self, n: int, f: dict, fontes: Fontes) -> dict:
        raiz = f.get("thread_ts") or f.get("ts")
        nota = {"q": "", "nota": f"li a conversa da mensagem [{n}]"}
        try:
            r = self._call(f"window.__FIO.ler({json.dumps(f['channel'])}, {json.dumps(raiz)}, null, 40)", timeout=45) or {}
        except Exception:
            r = {}
        if not r.get("ok"):
            return {**nota, "nota": f"não consegui ler a conversa da mensagem [{n}]"}
        antes = len(fontes.itens)
        for m in self._preparar(r.get("messages") or []):
            if raiz and str(m.get("ts")) != str(raiz):
                m = {**m, "thread_ts": raiz}
            fontes.mensagem(m, f)
        if len(fontes.itens) > antes:
            nota["nota"] += f", novas fontes de [{antes + 1}] a [{len(fontes.itens)}]"
        if r.get("incompleta") or fontes.letras >= MAX_ACHADOS:
            nota["nota"] += ", leitura parcial"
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

    def _pessoas_e_canais(self, contexto="") -> str:
        """Ordena antes de cortar. Um projeto ou uma pessoa pode estar fora dos mais recentes."""
        d = self.store.snapshot()
        termos = _termos(contexto) - _COMUNS
        pessoas = self._nomes_das_pessoas(d)
        for u in self._usuarios or []:
            apelido = u.get("apelido")
            if apelido and pessoas.get(u["id"]) and termos & _termos(apelido) and apelido != pessoas[u["id"]]:
                pessoas[u["id"]] += f" (@{apelido})"
        nomes = sorted(pessoas.items(), key=lambda p: -len(termos & _termos(p[1])))
        canais, temas = {}, {}
        for r in d.get("recentes") or []:
            if r.get("tipo") in ("canal", "privado") and r.get("id") and str(r.get("label")).startswith("#"):
                canais[r["id"]] = r["label"]
                # O texto do tema fica local. Só o nome do canal ajuda a montar a busca.
                temas[r["id"]] = _termos(r.get("tema"))
        for c in (d.get("seguidas") or {}).values():
            if c.get("channel") and str(c.get("name")).startswith("#"):
                canais.setdefault(c["channel"], c["name"])
        # A classificação das pendências liga nomes de projetos a canais com outro nome.
        projetos = {}
        for chave, p in (d.get("projeto_de") or {}).items():
            canal, nome = chave.partition(":")[0], p.get("nome")
            if canal in canais and termos & _termos(nome):
                projetos.setdefault(canal, set()).add(nome)

        peso = {ch: 2 * len(termos & _termos(nome)) + int(ch in projetos) + int(bool(termos & temas.get(ch, set())))
                for ch, nome in canais.items()}
        pistas, outros = [], []
        for ch in sorted(canais, key=peso.get, reverse=True)[:120]:
            filtro = f"in:{canais[ch]}"
            if ch in projetos:
                filtro += " (" + ", ".join(sorted(projetos[ch])[:3]) + ")"
            (pistas if peso[ch] else outros).append(filtro)
        dados = ["Pessoas: " + ", ".join(f"{n} <@{i}>" for i, n in nomes[:150] if n)]
        if pistas:
            dados.append("Canais relacionados pelo nome, tema ou projeto (pistas): " + ", ".join(pistas))
        if outros:
            dados.append("Canais recentes ou acompanhados: " + ", ".join(outros))
        return "\n".join(dados)

    def _o_que_o_fio_sabe(self, fontes: Fontes, contexto="") -> str:
        """As conversas acompanhadas (resumo e tarefas abertas), os pedidos sem resposta e as tarefas anotadas."""
        d = self.store.snapshot()
        feitos = d.get("feitos") or {}
        termos = _termos(contexto) - _COMUNS

        def prioridade(par):
            c = par[1]
            a = c.get("analise") or {}
            nomes = _termos(c.get("name")) | _termos(a.get("titulo") or c.get("titulo"))
            return (-len(termos & nomes), -len(termos & _termos(a.get("resumo"))), -float(c.get("last_ts") or 0))

        def prazo(x):
            return f" (prazo {x['prazo']})" if x.get("prazo") else ""

        def pediu(x):
            o = x.get("origem") or {}
            return f", de {o['de']} em {claude.quando_msg(o.get('ts'))}" if o.get("de") else ""

        cabe = MAX_SABE
        for k, c in sorted((d.get("seguidas") or {}).items(), key=prioridade):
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
