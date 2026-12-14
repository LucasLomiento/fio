"""A ponte: fala com o Slack pela porta de depuração, injeta o agente na página,
lê as conversas acompanhadas e manda para o Claude; guarda tudo no Store e avisa.

Não usa nada além da sessão que o Slack já tem aberta (a sua). O token do Slack
nunca sai da página; a ponte recebe só o texto das mensagens, para o Claude ler.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import threading
import time
from typing import Callable, Optional

import datetime as dt

from . import caderno, calendario, claude, pendencias, sistema
from .cdp import CDP, CDPError
from .chat import ChatMixin
from .extras import ExtrasMixin
from .store import Store

PORT = int(os.environ.get("FIO_SLACK_PORT", "9271"))
AGENT_JS = os.path.join(os.path.dirname(__file__), "pagejs", "agent.js")
VERSAO_AGENTE = 11   # mudou o agent.js? suba aqui e o V de lá (o Slack aberto só troca o agente se mudar)

_MENTION = re.compile(r"<@([A-Z0-9]+)>")
_CHAN = re.compile(r"<#[A-Z0-9]+\|([^>]*)>")
_SPECIAL = re.compile(r"<!(here|channel|everyone)>")
_LINK = re.compile(r"<(https?://[^|>]+)(?:\|([^>]+))?>")
_HTML = {"&amp;": "&", "&lt;": "<", "&gt;": ">"}


# ritmo (segundos; FIO_RITMO_ESCALA encurta tudo nos testes)
RITMO_ESCALA = float(os.environ.get("FIO_RITMO_ESCALA", "1") or 1)
CALMA = 180        # ninguém escreveu nesse tempo = conversa calma
ESPACO = 600       # entre duas leituras da mesma conversa
TETO = 1200        # a conversa não acalma: lê assim mesmo
URGENTE = 60       # DM ou te marcaram: basta 1 min de calma
LEITURAS_POR_CICLO = 2
EQUIPE_POR_RODADA = 4   # pessoas da equipe atualizadas por rodada (2 buscas no Slack cada)
EQUIPE_ESPACO = 6       # segundos entre uma pessoa e a próxima
URGENTE_ESPACO = 180   # mesmo em DM/menção, no mínimo 3 min entre leituras da mesma conversa
FALHOU = 300           # depois de uma falha espera 5 min, 10, 20… (até 2 h)
FALHAS_MAX = 3         # tantas falhas seguidas: para de tentar sozinho (o "Ler agora" ainda tenta)


def _quando(prazo: str) -> str:
    try:
        d = dt.datetime.fromisoformat(prazo)
    except ValueError:
        return prazo
    hoje = dt.date.today()
    dia = ("hoje" if d.date() == hoje else "amanhã" if d.date() == hoje + dt.timedelta(days=1)
           else d.strftime("%d/%m"))
    return dia + (d.strftime(" %H:%M") if "T" in prazo else "")


def js_hash(s: str) -> str:
    """O mesmo hash() da janela (ui/index.html), para achar as chaves das tarefas."""
    h = 0
    for ch in s:
        o = ord(ch)
        c = o if o < 0x10000 else 0xD800 + ((o - 0x10000) >> 10)
        h = (h * 31 + c) & 0xFFFFFFFF
    digitos, out = "0123456789abcdefghijklmnopqrstuvwxyz", ""
    while True:
        h, r = divmod(h, 36)
        out = digitos[r] + out
        if not h:
            return out


def _hhmm(iso: str) -> str:
    return iso[11:16] if "T" in iso else ""


def _expand(text: str, names: dict) -> str:
    text = _MENTION.sub(lambda m: "@" + names.get(m.group(1), "alguém"), text)
    text = _CHAN.sub(lambda m: "#" + (m.group(1) or "canal"), text)
    text = _SPECIAL.sub(lambda m: "@" + m.group(1), text)
    text = _LINK.sub(lambda m: m.group(2) or m.group(1), text)
    for a, b in _HTML.items():
        text = text.replace(a, b)
    return text


class Bridge(ChatMixin, ExtrasMixin):
    def __init__(self, store: Store, on_change: Optional[Callable[[], None]] = None):
        self.store = store
        self.on_change = on_change or (lambda: None)
        self.cdp: Optional[CDP] = None
        self._me: dict = {}
        self._stop = threading.Event()
        self._cadencia = float(os.environ.get("FIO_CADENCIA", "20"))  # segundos entre ciclos
        self._agent_src = open(AGENT_JS, encoding="utf-8").read()
        self._ciclos = 0
        self._ciclo_lock = threading.Lock()   # um ciclo por vez (laço + "atualizar agora")
        self._acordar = threading.Event()     # adianta o próximo ciclo
        self._fila_lock = threading.Lock()
        self._fila: list[dict] = []           # pedidos de acompanhar vindos do app
        self._quer_recentes = True
        self._quer_pendencias = True
        self.ocupado: dict[str, str] = {}     # chave -> "pensando"/"lendo"/"enviando" (a UI mostra)
        self._aprendendo = False
        self._estilo_tentado = 0.0
        claude.definir_estilo(self.store.get_estilo())
        self._lendo: set = set()               # conversas que o Claude está lendo agora
        self.apresentar: Optional[Callable[[], None]] = None   # o app traz a janela para a frente
        self._buscado: dict[str, float] = {}  # conversa acompanhada -> quando o Fio olhou por último
        self._latest_visto: dict = {}           # conversa -> o "latest" do canal na última busca
        self._quer_equipe = True
        self._equipe_tentou: dict = {}         # pessoa -> quando o Fio tentou atualizar por último
        self._equipe_so: set = set()           # só estas pessoas na próxima atualização (acabaram de entrar)
        self._equipe_rodando = False
        self._con_lock = threading.RLock()     # uma conexão por vez (ciclo, chat e imagens disputam)
        self._init_chat()

    # ---- conexão / injeção --------------------------------------------------
    def _conectar(self) -> bool:
        try:
            ws = CDP.pick_slack(PORT)
            if not ws:
                return False
            self.cdp = CDP(ws)
            self.cdp.connect()
            self.cdp.call("Runtime.enable")
            self.cdp.call("Page.enable")
            # injeta agora e também em toda navegação futura
            try:
                self.cdp.call("Page.addScriptToEvaluateOnNewDocument", {"source": self._agent_src})
            except CDPError:
                pass
            return True
        except Exception:
            self.cdp = None
            return False

    def _garantir_agente(self) -> bool:
        with self._con_lock:
            return self._garantir_agente_()

    def _garantir_agente_(self) -> bool:
        if not self.cdp or not self.cdp._alive:
            if not self._conectar():
                return False
        try:
            tem = self.cdp.evaluate(f"!!(window.__FIO && window.__FIO.v==={VERSAO_AGENTE})",
                                    await_promise=False, timeout=8)
            if not tem:
                self.cdp.evaluate(self._agent_src, await_promise=False, timeout=10)
            me = self.cdp.evaluate("window.__FIO.me()", await_promise=False, timeout=8) or {}
            if me.get("userId") and me.get("userId") != self._me.get("userId"):
                try:
                    p = self._call(f"window.__FIO.pessoas({json.dumps([me['userId']])})", timeout=10) or {}
                    eu = p.get(me["userId"]) or {}
                    me["nomeCompleto"] = eu.get("nome")
                    me["userName"] = (eu.get("nome") or "").split()[0] or None
                    me["avatar"] = eu.get("avatar")
                except Exception:
                    pass
                self._me = me
                self.store.set_me({k: me.get(k) for k in
                                   ("userId", "userName", "nomeCompleto", "teamId", "teamName", "avatar")})
            return bool(self._me)
        except Exception:
            self.cdp = None
            return False

    def _call(self, expr: str, timeout: float = 25):
        return self.cdp.evaluate(expr, await_promise=True, timeout=timeout)

    # ---- nomes --------------------------------------------------------------
    def _resolver(self, texts: list[str]) -> dict:
        ids = sorted({m for t in texts for m in _MENTION.findall(t or "")})
        if not ids:
            return {}
        try:
            return self._call(f"window.__FIO.names({json.dumps(ids)})") or {}
        except Exception:
            return {}

    def _preparar(self, msgs: list[dict]) -> list[dict]:
        names = self._resolver([m.get("text", "") for m in msgs])
        eu = self._me.get("userId")
        for m in msgs:
            m["text"] = _expand(m.get("text", ""), names)
            m["eu"] = bool(eu and m.get("user") == eu)
        return msgs

    # ---- pedidos vindos do app ------------------------------------------------
    def pedir_seguir(self, channel: str, ts: Optional[str] = None,
                     thread_ts: Optional[str] = None, silencioso: bool = False):
        """Pedido vindo do app (link copiado, botão no painel).
        Roda no próximo ciclo, que é adiantado. Silencioso (boas-vindas): sem aviso e sem pular para a conversa."""
        with self._fila_lock:
            self._fila.append({"channel": channel, "ts": ts, "thread_ts": thread_ts, "silencioso": silencioso})
        self.acordar()

    def pedir_recentes(self):
        self._quer_recentes = True
        self.acordar()

    def pedir_pendencias(self):
        self._quer_pendencias = True
        self.acordar()

    def acordar(self):
        self._acordar.set()

    def _marcar(self, k: str, estado: Optional[str]):
        if estado:
            self.ocupado[k] = estado
        else:
            self.ocupado.pop(k, None)
        self.on_change()

    def perguntar(self, k: str, pergunta: str):
        """Pergunta livre sobre uma conversa (roda numa thread do app)."""
        c = self.store.get(k)
        if not c or not pergunta.strip():
            return
        self.store.chat_add(k, "eu", pergunta.strip())
        self._marcar(k, "pensando")
        try:
            r = claude.perguntar(self._nome(), self._rotulo(c), c.get("mensagens", []),
                                 c.get("analise"), c.get("chat", []), pergunta.strip())
            if r.get("_erro"):
                self.store.chat_add(k, "claude", "Não consegui responder agora: " + r["_erro"], erro=True)
            else:
                self.store.chat_add(k, "claude", r.get("texto") or "(sem resposta)")
        finally:
            self._marcar(k, None)

    def rascunhar(self, k: str):
        """Escreve a sua resposta no seu jeito. Só roda quando você clica em "Escrever pra mim"."""
        c = self.store.get(k)
        if not c:
            return
        self._marcar(k, "escrevendo")
        try:
            r = claude.rascunhar(self._nome(), self._rotulo(c), c.get("mensagens", []),
                                 (c.get("analise") or {}).get("pergunta"))
            if r.get("texto"):
                self.store.set_rascunho(k, r["texto"], do_claude=True)
            else:
                self.store.evento("Claude não conseguiu escrever: " + (r.get("_erro") or "?"), k)
        finally:
            self._marcar(k, None)

    def reescrever(self, k: str, instrucao: str, rascunho: str):
        c = self.store.get(k)
        if not c:
            return
        self._marcar(k, "escrevendo")
        try:
            r = claude.reescrever(self._nome(), self._rotulo(c), c.get("mensagens", []),
                                  rascunho, instrucao)
            if r.get("texto"):
                self.store.set_rascunho(k, r["texto"], do_claude=True)
            else:
                self.store.evento("Claude não conseguiu reescrever: " + (r.get("_erro") or "?"), k)
        finally:
            self._marcar(k, None)

    def enviar(self, k: str, texto: str, thread_ts: Optional[str]) -> dict:
        """Manda a sua resposta no Slack (só quando você confirma no painel)."""
        c = self.store.get(k)
        if not c or not texto.strip():
            return {"ok": False, "error": "vazio"}
        if not self.cdp:
            return {"ok": False, "error": "Slack não conectado"}
        self._marcar(k, "enviando")
        try:
            r = self._call(f"window.__FIO.post({json.dumps(c['channel'])}, {json.dumps(texto)}, "
                           f"{json.dumps(thread_ts or c.get('thread_ts'))})") or {}
            if r.get("ok"):
                self.store.set_rascunho(k, "")
                self.store.evento(f"Você respondeu em {c.get('name', k)}", k)
                self.acordar()
            else:
                self.store.evento(f"O Slack recusou a mensagem: {r.get('error')}", k)
            return r
        except Exception as e:
            return {"ok": False, "error": str(e)}
        finally:
            self._marcar(k, None)

    # ---- pendências: responder sem acompanhar a conversa ------------------------
    def _item(self, key: str) -> Optional[dict]:
        p = self.store.data.get("pendencias") or {}
        return next((x for x in (p.get("voce") or []) + (p.get("outros") or []) if x.get("key") == key), None)

    @staticmethod
    def _titulo_item(x: dict) -> str:
        de = x.get("de") or x.get("quem") or ""
        if x.get("tipo") == "mencao":
            return f"{de} em {x.get('label') or '?'}"
        return x.get("label") or de or "?"

    def rascunhar_item(self, key: str, instrucao: Optional[str] = None, rascunho: str = ""):
        """Só quando você clica (Escrever pra mim / Outra versão / Mais curta…)."""
        it = self._item(key)
        if not it:
            return
        self._marcar(key, "escrevendo")
        try:
            msgs = it.get("contexto") or [{"ts": it.get("ultima_ts"), "userName": it.get("de"), "text": it.get("texto")}]
            rotulo = it.get("label") or "?"
            if it.get("titulo"):
                rotulo += f" (uma thread: “{it['titulo']}”)"
            if instrucao:
                r = claude.reescrever(self._nome(), rotulo, msgs, rascunho, instrucao)
            else:
                r = claude.rascunhar(self._nome(), rotulo, msgs, it.get("texto"))
            if r.get("texto"):
                self.store.set_rascunho_item(key, r["texto"], do_claude=True)
            else:
                self.store.evento("Claude não conseguiu escrever: " + (r.get("_erro") or "?"))
        finally:
            self._marcar(key, None)

    def enviar_item(self, key: str, texto: str) -> dict:
        """Manda a resposta de uma pendência (só depois da sua confirmação na janela)."""
        it = self._item(key)
        if not it or not texto.strip():
            return {"ok": False, "error": "vazio"}
        if not self.cdp:
            return {"ok": False, "error": "Slack não conectado"}
        # menção num canal: responde na thread da mensagem; DM: na conversa
        thread = it.get("root") if it.get("tipo") == "mencao" else it.get("thread_ts")
        self._marcar(key, "enviando")
        try:
            r = self._call(f"window.__FIO.post({json.dumps(it['channel'])}, {json.dumps(texto)}, "
                           f"{json.dumps(thread)})") or {}
            if r.get("ok"):
                self.store.set_rascunho_item(key, None)
                self.store.tirar_pendencia(key, self._titulo_item(it))
                self.store.evento(f"Você respondeu {self._titulo_item(it)}")
                self.pedir_pendencias()
            else:
                self.store.evento(f"O Slack recusou a mensagem: {r.get('error')}")
            return r
        except Exception as e:
            return {"ok": False, "error": str(e)}
        finally:
            self._marcar(key, None)

    # ---- seu jeito de escrever -----------------------------------------------
    def aprender_estilo(self):
        """Lê as suas mensagens (só leitura), o Claude estuda e guarda um guia do
        seu jeito de escrever; daí em diante toda resposta sugerida segue o guia."""
        if self._aprendendo or not self.cdp:
            return
        self._aprendendo = True
        try:
            self._marcar("__estilo", "lendo as suas mensagens")
            r = self._call("window.__FIO.meusTextos(6)", timeout=180) or {}
            if not r.get("ok"):
                self.store.evento("Não consegui ler as suas mensagens: " + str(r.get("error")))
                return
            msgs = [m for m in self._preparar(r.get("mensagens", [])) if len(m["text"].strip()) >= 2]
            if len(msgs) < 10:
                self.store.evento("Poucas mensagens suas para aprender o seu jeito de escrever")
                return
            # pares "o que disseram -> o que você respondeu": DMs e threads, variados por conversa
            cand = [m for m in msgs if (m["tipo"] == "dm" or m.get("thread_ts")) and len(m["text"]) >= 20]
            por_conv: dict[str, int] = {}
            escolhidas = []
            for m in cand:
                if por_conv.get(m["channel"], 0) >= 3:
                    continue
                por_conv[m["channel"]] = por_conv.get(m["channel"], 0) + 1
                escolhidas.append(m)
                if len(escolhidas) >= 24:
                    break
            pares = []
            for i, m in enumerate(escolhidas):
                self._marcar("__estilo", f"lendo o contexto das respostas ({i + 1}/{len(escolhidas)})")
                try:
                    a = self._call(f"window.__FIO.anterior({json.dumps(m['channel'])}, {json.dumps(m['ts'])}, "
                                   f"{json.dumps(m.get('thread_ts'))})", timeout=20)
                except Exception:
                    a = None
                if a and a.get("text"):
                    ctx = _expand(a["text"], self._resolver([a["text"]]))
                    pares.append({"de": a.get("userName"), "contexto": ctx, "resposta": m["text"], "tipo": m["tipo"]})
                time.sleep(0.8)  # devagar, para não esbarrar no limite de chamadas do Slack
            self._marcar("__estilo", f"o Claude está estudando {len(msgs)} mensagens suas")
            res = claude.aprender_estilo(self._nome(), msgs, pares)
            if res.get("_erro") or not res.get("guia"):
                self.store.evento("O Claude não conseguiu estudar o seu jeito: " + str(res.get("_erro"))[:80])
                return
            exemplos = [pares[i - 1] for i in res.get("exemplos", []) if 1 <= i <= len(pares)][:12]
            if len(exemplos) < 6:  # completa com pares reais se o Claude escolheu poucos
                exemplos += [p for p in pares if p not in exemplos][: 8 - len(exemplos)]
            estilo = {"guia": res["guia"].strip(), "idiomas": res.get("idiomas"), "frases": res.get("frases", [])[:15],
                      "exemplos": exemplos, "n_mensagens": len(msgs), "n_pares": len(pares),
                      "desde": min(float(m["ts"]) for m in msgs), "atualizado": time.time(), "editado": False}
            self.store.set_estilo(estilo)
            claude.definir_estilo(estilo)
            self.store.evento(f"Aprendi o seu jeito de escrever ({len(msgs)} mensagens)")
        except Exception as e:
            self.store.evento("Falha ao aprender o seu jeito de escrever: " + str(e)[:80])
        finally:
            self._aprendendo = False
            self._marcar("__estilo", None)

    def editar_estilo(self, guia: str):
        e = self.store.get_estilo()
        if not e or not e.get("guia"):
            return
        e["guia"], e["editado"] = guia.strip(), True
        self.store.set_estilo(e)
        claude.definir_estilo(e)

    def esquecer_estilo(self):
        # fica registrado que você apagou: o Fio não reaprende sozinho, só se você pedir
        self.store.set_estilo({"desligado": True, "atualizado": time.time()})
        claude.definir_estilo(None)
        self.store.evento("Apaguei o que tinha aprendido do seu jeito de escrever")
        self.on_change()

    # ---- acompanhar -----------------------------------------------------------
    def _seguir(self, p: dict) -> bool:
        ch = p.get("channel")
        if not ch:
            return False
        thread_ts, titulo = p.get("thread_ts"), None
        # mensagem de uma thread (ou pai de uma) -> acompanha a thread
        if p.get("ts") or thread_ts:
            try:
                t = self._call(f"window.__FIO.threadOf({json.dumps(ch)}, {json.dumps(thread_ts or p['ts'])})")
            except Exception:
                t = None
            if t and t.get("thread_ts"):
                thread_ts = t["thread_ts"]
                texto = t.get("texto") or ""
                titulo = _expand(texto, self._resolver([texto])).replace("\n", " ").strip()[:90] or None
        k_existente = self.store.chave(ch, thread_ts) if thread_ts else ch
        if self.store.seguindo(ch, thread_ts):
            if not p.get("silencioso"):
                self._focar(k_existente if k_existente in self.store.data["seguidas"] else ch)
            return False
        try:
            nome = self._call(f"window.__FIO.channelName({json.dumps(ch)})") or ch
        except Exception:
            nome = ch
        k = self.store.seguir(ch, nome, thread_ts=thread_ts, titulo=titulo)
        if k:
            if not p.get("silencioso"):
                self._focar(k)
            self._marcar(k, "lendo")
            try:
                self._coletar(k)
                self._ler(k, "primeira")
            finally:
                self._marcar(k, None)
        return bool(k)

    def _focar(self, k: str):
        # a janela do Fio abre direto nesta conversa
        self.store.data["foco"] = {"chave": k, "t": time.time()}
        self.on_change()

    # ---- um ciclo -----------------------------------------------------------
    def ciclo(self):
        with self._ciclo_lock:
            self._ciclo()

    def _ciclo(self):
        # A agenda é local, inclusive durante uma queda do Slack. Atualiza também
        # na virada do dia e quando o fuso do computador muda.
        agora = time.time()
        dia = dt.datetime.fromtimestamp(agora).astimezone()
        referencia = (dia.date(), dia.utcoffset())
        if referencia != getattr(self, "_dia_agenda", None) or agora >= getattr(self, "_proxima_agenda", 0):
            self._dia_agenda = referencia
            self._proxima_agenda = agora + 600
            try:
                estado, reunioes = calendario.consultar_hoje()
                self.store.set_reunioes(self._donos_agenda(reunioes), estado)
                if estado == "erro":
                    self._proxima_agenda = agora + 60
            except Exception:
                self._proxima_agenda = agora + 60
        ok = self._garantir_agente()
        self.store.set_slack_ok(bool(ok and self._me.get("hasToken")))
        if not ok:
            if self.store.data.get("pessoais") and self._lembretes(so_pessoais=True):
                self.store.save()
            self.on_change()
            return
        mudou = False

        # 1) novos pedidos de acompanhar (✦ no Slack, painel, link copiado)
        try:
            pend = self._call("window.__FIO.drainPending()") or []
        except Exception:
            pend = []
        with self._fila_lock:
            pend = list(pend) + self._fila
            self._fila = []
        for p in pend:
            try:
                if self._seguir(p):
                    mudou = True
            except Exception:
                pass

        # 2) conversas acompanhadas: traz o que é novo (sem Claude) e lê com o Claude quando o ritmo deixa
        try:
            if self._acompanhar():
                mudou = True
        except Exception:
            pass

        # 3) menções a mim (a cada 3 ciclos)
        if self._ciclos % 3 == 0:
            if self._atualizar_mencoes():
                mudou = True

        # 4) conversas recentes (a cada ~2 min, ou quando o painel pede)
        if self._quer_recentes or self._ciclos % 6 == 0:
            self._quer_recentes = False
            if self._atualizar_recentes():
                mudou = True

        # 4b) o que espera você / o que você espera / suas promessas (sem o Claude, a cada ~2 min)
        if self._quer_pendencias or self._ciclos % 6 == 0:
            self._quer_pendencias = False
            if self._atualizar_pendencias():
                mudou = True

        # 4d) modo líder: as pessoas da equipe (a cada ~5 min, ou logo que alguém entra), numa linha à parte
        if (self.store.config().get("modo_lider") and self.store.equipe() and not self._equipe_rodando
                and (self._quer_equipe or self._ciclos % max(1, int(300 / self._cadencia)) == 0)):
            so, self._quer_equipe = (self._equipe_so or None), False
            self._equipe_so = set()
            self._equipe_rodando = True
            threading.Thread(target=self._atualizar_equipe, args=(so,), daemon=True).start()

        # 4c) lembretes: promessa perto do prazo, item adiado que voltou, "me lembre se ninguém responder"
        try:
            if self._lembretes():
                mudou = True
        except Exception:
            pass
        try:
            if self._ver_cobrancas():
                mudou = True
        except Exception:
            pass

        # 5) seu jeito de escrever: aprende sozinho na primeira vez (e tenta de novo a cada hora se falhar)
        cfg = self.store.config()
        if (not self._aprendendo and self.store.get_estilo() is None
                and cfg.get("boas_vindas") and cfg.get("estilo_auto") and cfg.get("claude_auto")
                and time.time() - self._estilo_tentado > 3600):
            self._estilo_tentado = time.time()
            threading.Thread(target=self.aprender_estilo, daemon=True).start()

        self.store.data["ultimo_ciclo"] = time.time()
        self._ciclos += 1
        if mudou:
            self.store.save()
        self.on_change()

    def _nome(self) -> str:
        return self._me.get("userName") or "você"

    @staticmethod
    def _rotulo(c: dict) -> str:
        r = c.get("name", "?")
        if c.get("thread_ts"):
            r += f" (uma thread: “{c.get('titulo') or '…'}”)"
        return r

    # ---- ritmo: quando o Claude lê (ver docs/caderno-ritmo-lider.md) -------------------------
    def analisar_agora(self, k: str):
        """Clique em "Ler agora": lê as pendentes já (ou monta o caderno, se ainda não tem)."""
        c = self.store.data["seguidas"].get(k)
        if not c:
            return
        self._marcar(k, "lendo")

        def rodar():
            try:
                self._coletar(k)
                if c.get("caderno") is None and not c.get("analise"):
                    self._ler(k, "primeira", forcar=True)
                else:
                    self._ler(k, "novas", forcar=True)
            finally:
                self._marcar(k, None)
                self.on_change()
        threading.Thread(target=rodar, daemon=True).start()

    def reler_zero(self, k: str):
        """Refaz "do que se trata" e as decisões lendo as últimas mensagens; as tarefas ficam."""
        if k not in self.store.data["seguidas"]:
            return
        self._marcar(k, "lendo")

        def rodar():
            try:
                self._ler(k, "zero")
            finally:
                self._marcar(k, None)
                self.on_change()
        threading.Thread(target=rodar, daemon=True).start()

    def reabrir_tarefa(self, k: str, tid) -> bool:
        """Desfaz uma conclusão do Claude: a tarefa volta a abrir e aquela mensagem deixa de contar."""
        c = self.store.data["seguidas"].get(k)
        cad = (c or {}).get("caderno")
        if not cad:
            return False
        for t in cad.get("tarefas", []):
            if t.get("id") == tid and t.get("status") == "feita":
                prova = (t.get("prova") or {}).get("ts")
                if prova:
                    t.setdefault("nao_por", []).append(prova)
                t["status"], t["feita_em"], t["prova"], t["visto"] = "aberta", None, None, time.time()
                self._recalcular_visao(k)
                self.store.evento(f"Reaberta: {t['texto'][:80]}", k)
                self.store.save()
                self.on_change()
                return True
        return False

    def _recalcular_visao(self, k: str):
        c = self.store.data["seguidas"].get(k)
        if not c or not c.get("caderno"):
            return
        a = c.get("analise") or {}
        base = {x: a.get(x) for x in ("titulo", "resumo", "me_envolve", "pendente_resposta", "pergunta",
                                      "prioridade", "permalink", "ultima_msg", "ultima_de")}
        c["analise"] = caderno.visao(c["caderno"], k, self._me.get("userId"), base)

    def _coletar(self, k: str) -> int:
        """Traz as mensagens novas de uma conversa acompanhada (sem Claude). Devolve quantas."""
        c = self.store.data["seguidas"].get(k)
        if not c:
            return 0
        ch = c.get("channel") or k.split(":")[0]
        last = 0 if not c.get("mensagens") else (c.get("last_ts", 0) or 0)
        try:
            h = self._call(f"window.__FIO.history({json.dumps(ch)}, {json.dumps(str(last))}, "
                           f"{json.dumps(c.get('thread_ts'))})", timeout=40)
        except Exception:
            return 0
        self._buscado[k] = time.time()
        if not h or not h.get("ok"):
            return 0
        msgs = self._preparar(h.get("messages", []))
        if not msgs:
            return 0
        novas = self.store.juntar_mensagens(k, msgs)
        self.store.coletou(k, max(float(m["ts"]) for m in msgs), novas)
        return len(novas)

    def _pode_tentar(self, c: dict, agora: float) -> bool:
        """Depois de falhar: espera 5/10/20 min…; depois de FALHAS_MAX seguidas, só pelo clique."""
        falhas = int(c.get("falhas") or 0)
        if falhas >= FALHAS_MAX:
            return False
        espera = min(FALHOU * 2 ** max(0, falhas - 1), 7200) * RITMO_ESCALA
        return agora - float(c.get("falhou_em") or 0) >= espera

    def _ritmo(self, c: dict, agora: float) -> dict:
        """Decide se o Claude lê esta conversa agora (ver o topo de docs/caderno-ritmo-lider.md)."""
        pend = set(c.get("pendentes") or [])
        if not pend:
            return {"ler": False, "n": 0}
        msgs = c.get("mensagens") or []
        outros = [m for m in msgs if m["ts"] in pend and not m.get("eu")]
        if not outros:
            return {"ler": False, "n": 0}
        e = RITMO_ESCALA
        ultimo = max(float(m["ts"]) for m in msgs)
        quieto = agora - ultimo
        taxa = sum(1 for m in msgs if float(m["ts"]) > agora - 300 * e) / 5
        primeira = min(float(m["ts"]) for m in outros)
        lido = float(c.get("lido_claude_em") or 0)
        ch = c.get("channel") or ""
        urgente = ch.startswith("D") or any(m.get("mencionaMe") for m in outros)
        r = {"n": len(outros), "urgente": urgente, "primeira": primeira}
        falhas = int(c.get("falhas") or 0)
        if falhas >= FALHAS_MAX:
            return {**r, "ler": False, "motivo": "parou"}
        espera = min(FALHOU * 2 ** max(0, falhas - 1), 7200) * e
        if agora - float(c.get("falhou_em") or 0) < espera:
            return {**r, "ler": False, "motivo": "falhou", "ate": float(c["falhou_em"]) + espera}
        if agora - primeira >= TETO * e:
            return {**r, "ler": True, "motivo": "teto"}
        if urgente and quieto >= URGENTE * e and agora - lido >= URGENTE_ESPACO * e:
            return {**r, "ler": True, "motivo": "urgente"}
        calma = quieto >= CALMA * e and taxa <= 2
        if calma and agora - lido >= ESPACO * e:
            return {**r, "ler": True, "motivo": "calma"}
        ate = min(primeira + TETO * e, max(ultimo + CALMA * e, lido + ESPACO * e))
        if urgente:
            ate = min(ate, max(ultimo + URGENTE * e, lido + URGENTE_ESPACO * e))
        return {**r, "ler": False, "motivo": "espaco" if calma else "agitada", "ate": ate}

    def _acompanhar(self) -> bool:
        """Passo 2 do ciclo: olha as conversas acompanhadas e chama o Claude só quando o ritmo deixa."""
        seg = self.store.data["seguidas"]
        if not seg:
            return False
        mudou = False
        try:
            r = self._call("window.__FIO.ultimas()", timeout=30) or {}
            ultimas = r.get("ultimas") if r.get("ok") else None
        except Exception:
            ultimas = None
        agora = time.time()
        feitos = self.store.data.setdefault("feitos", {})
        for k in list(seg.keys()):
            c = seg.get(k)
            if not c:
                continue
            if c.get("caderno") is None and c.get("analise") and not c["analise"].get("_erro"):
                # conversa lida pelo Fio antigo: as tarefas ganham número já (as marcações de feito vão junto)
                cad = caderno.migrar(c, k, feitos, js_hash, self._me.get("userId"), self._chaves_antigas())
                if cad:
                    c["caderno"] = cad
                    if c.get("analise_pendente") and not c.get("pendentes"):
                        # o Fio antigo guardou mensagens sem ler (leitura automática desligada): continuam na fila
                        ate = float(c.get("analisado_ts") or 0)
                        c["pendentes"] = [m["ts"] for m in c.get("mensagens") or [] if float(m["ts"]) > ate]
                    self._recalcular_visao(k)
                    mudou = True
            ch = c.get("channel") or k.split(":")[0]
            intervalo = 60 if c.get("thread_ts") else 120
            # o "latest" do Slack é a última mensagem do canal (resposta em thread não mexe nele):
            # thread acompanhada só pelo intervalo; canal quando o latest mudou desde a última busca
            latest = (ultimas or {}).get(ch)
            mexeu = (not c.get("thread_ts")) and (ultimas is None or latest != self._latest_visto.get(k))
            if not c.get("mensagens") or mexeu or agora - self._buscado.get(k, 0) >= intervalo * min(1, RITMO_ESCALA * 4):
                self._latest_visto[k] = latest
                try:
                    if self._coletar(k):
                        mudou = True
                except Exception:
                    pass
        auto = self.store.config().get("claude_auto", True)
        agora = time.time()
        pausa = self.store.data.get("claude_pausa") or {}
        pausado = float(pausa.get("ate") or 0) > agora
        if pausa and not pausado:
            self.store.data["claude_pausa"] = None
            mudou = True
        fila = []
        for k, c in list(seg.items()):
            r = self._ritmo(c, agora)
            novo = {"n": r["n"], "motivo": r.get("motivo"), "ate": r.get("ate")} if r["n"] and not r.get("ler") else None
            if r.get("ler") and pausado:
                novo, r = {"n": r["n"], "motivo": "limite", "ate": float(pausa["ate"])}, {**r, "ler": False}
            if novo != c.get("ritmo"):
                c["ritmo"] = novo
                mudou = True
            if not r["n"]:
                continue
            if not auto:
                if not c.get("analise_pendente"):
                    c["analise_pendente"] = True
                    mudou = True
                continue
            if r.get("ler") and not self._marcado(k):
                fila.append((0 if r.get("urgente") else 1, r.get("primeira", agora), k))
        if auto and not pausado and len(fila) < LEITURAS_POR_CICLO:
            # caderno lido com regras antigas: uma releitura, uma vez (a leitura em _ler_ vira "rever")
            na_fila = {k for _, _, k in fila}
            for k, c in list(seg.items()):
                cad = c.get("caderno")
                if (k in na_fila or not cad or int(cad.get("regras") or 1) >= caderno.REGRAS
                        or not c.get("mensagens") or self._marcado(k) or not self._pode_tentar(c, agora)):
                    continue
                fila.append((2, float(c.get("adicionado") or 0), k))
        for _, _, k in sorted(fila)[:LEITURAS_POR_CICLO]:
            try:
                if self._ler(k, "novas"):
                    mudou = True
            except Exception:
                pass
        return mudou

    def _nomes(self, msgs: list[dict]) -> dict:
        """nome em minúsculas -> (nome, id do Slack): de quem fala na conversa, da equipe e do espaço."""
        nomes: dict = {}
        for u in (self._usuarios or []):
            if u.get("nome"):
                nomes.setdefault(u["nome"].lower(), (u["nome"], u["id"]))
        for p in self.store.equipe():
            nomes[p["nome"].lower()] = (p["nome"], p["id"])
        for m in msgs:
            if m.get("userName") and m.get("user"):
                nomes[m["userName"].lower()] = (m["userName"], m["user"])
        return nomes

    def _ler(self, k: str, modo: str = "novas", forcar: bool = False) -> bool:
        """Uma leitura do Claude. modo: novas (as pendentes) | primeira (monta o caderno) | zero (refaz).
        Uma leitura por conversa de cada vez (o ciclo e o "Ler agora" podem coincidir)."""
        with self._fila_lock:
            if k in self._lendo:
                return False
            self._lendo.add(k)
        try:
            return self._ler_(k, modo, forcar)
        finally:
            with self._fila_lock:
                self._lendo.discard(k)

    def _ler_(self, k: str, modo: str, forcar: bool) -> bool:
        c = self.store.data["seguidas"].get(k)
        if not c:
            return False
        pausa = float((self.store.data.get("claude_pausa") or {}).get("ate") or 0)
        if not forcar and modo != "zero" and (not self.store.config().get("claude_auto", True) or pausa > time.time()):
            c["analise_pendente"] = True   # leitura automática desligada, ou o plano no limite: espera o clique
            return True
        feitos = self.store.data.setdefault("feitos", {})
        me_id, me_nome = self._me.get("userId"), self._nome()
        cad = c.get("caderno")
        if cad is None:
            cad = caderno.migrar(c, k, feitos, js_hash, me_id, self._chaves_antigas())
            if cad is None:
                cad, modo = caderno.novo(), ("zero" if modo == "zero" else "primeira")
        msgs = c.get("mensagens") or []
        if modo == "novas" and int(cad.get("regras") or 1) < caderno.REGRAS and msgs:
            # caderno feito com regras antigas (só as suas tarefas, ou só as da equipe da época):
            # esta leitura vê a conversa inteira de novo, com o caderno como está, e anota o que faltou
            modo = "rever"
        pend = set(c.get("pendentes") or [])
        if modo in ("primeira", "zero", "rever"):
            novas, contexto = msgs[-caderno.PRIMEIRA:], []
        else:
            novas = [m for m in msgs if m["ts"] in pend]
            if not novas:
                c["analise_pendente"] = False
                return False
            ini = float(novas[0]["ts"])
            contexto = [m for m in msgs if m["ts"] not in pend and float(m["ts"]) < ini][-caderno.CONTEXTO:]
        if not novas:
            return False
        ctx_txt, novas_txt, mapa = caderno.numerar(contexto, novas)
        equipe = [p["nome"] for p in self.store.equipe()] if self.store.config().get("modo_lider") else []
        if not self._marcado(k):
            self._marcar(k, "lendo")
        try:
            delta = claude.ler_conversa(me_nome, self._rotulo(c), caderno.texto(cad, k, feitos, me_nome, zero=(modo == "zero"),
                                                                  sem_assunto=(modo == "rever")),
                                        ctx_txt, novas_txt, equipe, primeira=(modo != "novas"))
        finally:
            if self.ocupado.get(k) == "lendo":
                self._marcar(k, None)
        agora = time.time()
        if not isinstance(delta, dict) or delta.get("_erro"):
            erro = (delta or {}).get("_erro", "sem resposta") if isinstance(delta, dict) else "resposta estranha"
            self._falhou(c, k, str(erro), agora)
            return True
        try:
            # A pessoa pode ter concluído uma tarefa durante a leitura.
            res = caderno.aplicar(cad, delta, mapa, k, self.store.data["feitos"], me_id, me_nome, self._nomes(msgs), agora,
                                  zero=(modo == "zero"))
            c["caderno"] = cad
            base = {x: delta.get(x) for x in ("titulo", "resumo", "me_envolve", "pendente_resposta", "pergunta",
                                              "prioridade")}
            ultima = novas[-1]
            base.update({"permalink": ultima.get("permalink"), "ultima_msg": (ultima.get("text") or "")[:160],
                         "ultima_de": ultima.get("userName")})
            analise = caderno.visao(cad, k, me_id, base)
        except Exception as e:
            # resposta fora do formato: conta como falha (senão a conversa seria lida de novo a cada ciclo)
            self._falhou(c, k, f"resposta que o Fio não entendeu ({type(e).__name__})", agora)
            return True
        lidas = {m["ts"] for m in novas}
        lido_ate = max(float(m["ts"]) for m in novas)
        # tira da fila só o que o Claude leu (o que chegou enquanto ele pensava fica para a próxima)
        c["pendentes"] = [t for t in (c.get("pendentes") or [])
                          if t not in lidas and (modo == "novas" or float(t) > lido_ate)]
        c["lido_claude_em"], c["analise_pendente"], c["ritmo"], c["falhou_em"], c["falhas"] = agora, False, None, 0, 0
        if res.get("paradas"):
            self.store.evento(f"{res['paradas']} tarefa(s) parada(s) há mais de 30 dias saíram de {c.get('name', k)}", k)
        self.store.atualizar_conversa(k, lido_ate, analise, len(novas))
        nome = c.get("name", k)
        if modo == "primeira":
            self.store.evento(f"Claude leu {nome}", k)
        elif modo == "rever":
            n = len(res["novas"])
            self.store.evento(f"Claude releu {nome} com as regras novas"
                              + (f": {n} tarefa(s) que faltavam" if n else ": nenhuma tarefa faltando"), k)
        elif modo == "zero":
            self.store.evento(f"Claude releu {nome} do zero", k)
        else:
            de_outros = sum(1 for m in novas if not m.get("eu"))
            if de_outros:
                self.store.evento(f"Claude leu {de_outros} nova(s) em {nome}", k)
            for t in res["concluidas"]:
                self.store.evento(f"Concluída em {nome}: {t['texto'][:70]}", k)
            self._avisar_tarefas_novas(k, c, res["novas"])
        self.store.save()
        return True

    def _chaves_antigas(self) -> list:
        """Onde mais a chave antiga de uma tarefa aparece (adiar e lembretes já dados)."""
        d = self.store.data
        av, ad = d.setdefault("avisados", {}), d.setdefault("adiados", {})
        return [(ad, ""), (av, "prom:"), (av, "adiado:")]

    def _falhou(self, c: dict, k: str, erro: str, agora: float):
        """O Claude não leu: espera cada vez mais; depois de FALHAS_MAX seguidas, só pelo clique."""
        c["falhou_em"] = agora
        nome = c.get("name", k)
        ate = claude.limite_ate(erro)
        if ate:
            # limite do plano: para de tentar sozinho até voltar (clique em "Ler agora" ainda tenta)
            self.store.data["claude_pausa"] = {"ate": ate, "t": agora}
            self.store.evento("O Claude chegou no limite do plano; o Fio volta a ler sozinho às "
                              + time.strftime("%H:%M", time.localtime(ate)), k)
        else:
            c["falhas"] = int(c.get("falhas") or 0) + 1
            if c["falhas"] >= FALHAS_MAX:
                c["analise_pendente"] = True
                self.store.evento(f"O Claude não conseguiu ler {nome} ({erro[:60]}); o Fio parou de tentar sozinho. "
                                  "Clique em Ler agora para tentar de novo.", k)
            else:
                self.store.evento(f"Claude não leu {nome}: {erro[:80]}", k)
        try:
            self.store.save()
        except Exception:
            pass

    def _avisar_tarefas_novas(self, k: str, c: dict, novas: list[dict]):
        """Aviso na área de trabalho só para tarefa nova que outra pessoa te passou."""
        novas = [t for t in novas if t.get("dono") == "eu" and t.get("tipo") == "pediram"]
        if not novas:
            return
        nome = c.get("name", k)
        if len(novas) == 1:
            t = novas[0]
            detalhe = " · ".join(x for x in (
                f"pedido por {t['para']}" if t.get("para") else "",
                nome,
                ("prazo " + _quando(t["prazo"])) if t.get("prazo") else "",
            ) if x)
            self._notificar("Nova tarefa: " + t.get("texto", "")[:90], detalhe, "tarefa", abrir=k)
        else:
            self._notificar(f"{len(novas)} tarefas novas em {nome}",
                            " · ".join(t.get("texto", "")[:50] for t in novas[:3]), "tarefa", abrir=k)
        self.store.evento(f"Tarefa nova em {nome}: " + novas[0].get("texto", "")[:80], k)

    # ---- modo líder ---------------------------------------------------------
    def pedir_equipe(self, uid: Optional[str] = None):
        if uid:
            self._equipe_so.add(uid)
        self._quer_equipe = True
        self.acordar()

    def _ler_como(self, uid: str):
        """ler() da varredura de pendências, do ponto de vista de outra pessoa (ela é o "eu")."""
        def ler(ch, th, oldest, limite):
            try:
                x = self._call(f"window.__FIO.ler({json.dumps(ch)}, {json.dumps(th)}, {json.dumps(oldest)}, "
                               f"{int(limite)})", timeout=30)
            except Exception:
                return None
            time.sleep(0.4)  # devagar: é a sessão do seu Slack
            if not x or not x.get("ok"):
                return None
            msgs = x.get("messages", [])
            for m in msgs:
                m["mencionaMe"] = f"<@{uid}>" in (m.get("raw") or "")
                m["reagi"] = False   # o Slack só diz se VOCÊ reagiu
            msgs = self._preparar(msgs)
            for m in msgs:
                m["eu"] = m.get("user") == uid
            return msgs
        return ler

    def _atualizar_equipe(self, so: Optional[set] = None) -> bool:
        """Para cada pessoa da equipe: status, promessas dela, o que pedem a ela e o que ela espera. Sem Claude."""
        try:
            me = self._me.get("userId")
            dados = self.store.data.get("equipe_dados") or {}
            pessoas = [p for p in self.store.equipe() if p["id"] != me and (not so or p["id"] in so)]
            # poucas por rodada, as mais desatualizadas primeiro: a busca do Slack aguenta ~20 por minuto
            # (e é a mesma sessão que você usa no Slack)
            def visto(uid):   # última vez que tentou (deu certo ou não): quem falha não volta na hora
                return max(float((dados.get(uid) or {}).get("atualizado") or 0), self._equipe_tentou.get(uid, 0))
            pessoas.sort(key=lambda p: visto(p["id"]))
            pessoas = pessoas[:EQUIPE_POR_RODADA]
            caches = self.store.data.setdefault("equipe_cache", {})
            mudou = False
            for n, p in enumerate(pessoas):
                uid = p["id"]
                self._equipe_tentou[uid] = time.time()
                if n:
                    time.sleep(EQUIPE_ESPACO * min(1, RITMO_ESCALA * 10))
                try:
                    info = self._call(f"window.__FIO.pessoa({json.dumps(uid)})", timeout=30) or {}
                    t = self._call(f"window.__FIO.textosDe({json.dumps(uid)}, 1)", timeout=60) or {}
                    mn = self._call(f"window.__FIO.mentions(0, 30, {json.dumps(uid)})", timeout=60) or {}
                except Exception:
                    continue
                velho = (self.store.data.get("equipe_dados") or {}).get(uid) or {}
                if not t.get("ok") or not mn.get("ok"):
                    # busca recusada (limite por minuto do Slack, desconectou): fica com o que já tinha
                    if info.get("ok") and velho:
                        self.store.set_equipe_dados(uid, {**velho, "info": info})
                        mudou = True
                    continue
                textos = t.get("mensagens", [])
                for m in textos:
                    m["raw"] = m.get("text", "")
                textos = self._preparar(textos)
                for m in textos:
                    m["eu"] = m.get("user") == uid
                mencoes = [m for m in self._preparar(mn.get("matches", [])) if m.get("user") != uid]
                v = pendencias.Varredura(uid, self._ler_como(uid), caches.setdefault(uid, {}), orcamento=4) \
                    .rodar([], mencoes, textos, set())
                ult = max(textos, key=lambda m: float(m["ts"]), default=None)
                self.store.set_equipe_dados(uid, {
                    "info": info if info.get("ok") else (velho.get("info") or {"id": uid, "nome": p["nome"],
                                                                                "avatar": p.get("avatar")}),
                    "atualizado": time.time(),
                    "promessas": pendencias.juntar_promessas(velho.get("promessas") or [], v["promessas"],
                                                             relidas=textos),
                    "esperam": v["voce"], "espera": v["outros"],
                    "ultima": ({"ts": ult["ts"], "label": ult.get("label"), "channel": ult.get("channel"),
                                "thread_ts": ult.get("thread_ts"), "texto": (ult.get("text") or "")[:160]}
                               if ult else None),
                    "msgs_hoje": v["minhas_hoje"],
                })
                mudou = True
            # quem saiu da equipe enquanto a rodada andava não deixa sobra
            na_equipe = {p["id"] for p in self.store.equipe()}
            for uid in [u for u in caches if u not in na_equipe]:
                caches.pop(uid, None)
            # ainda tem gente sem dados ou com dados velhos: a próxima rodada vem no próximo ciclo
            dados = self.store.data.get("equipe_dados") or {}
            if not so and any(time.time() - visto(u) > 300 for u in na_equipe if u != me):
                self._quer_equipe = True
            if mudou:
                self.store.data["reunioes"] = self._donos_agenda(self.store.data.get("reunioes") or [])
                self.store.save()
                self.on_change()
            return mudou
        finally:
            self._equipe_rodando = False

    def _donos_agenda(self, reunioes: list[dict]) -> list[dict]:
        """Evento da agenda de alguém da equipe (calendário com o e-mail ou o nome da pessoa no Thunderbird)."""
        donos = []
        dados = self.store.data.get("equipe_dados") or {}
        for p in self.store.equipe():
            info = (dados.get(p["id"]) or {}).get("info") or {}
            donos.append((p["id"], (info.get("email") or "").lower(), (info.get("nome") or p["nome"] or "").lower()))
        for r in reunioes:
            a = (r.get("agenda") or "").lower()
            r["pessoa"] = None
            for uid, email, nome in donos:
                if a and ((email and email in a) or (nome and (a == nome or a.startswith(nome + " ")))):
                    r["pessoa"] = uid
                    break
        return reunioes

    def resumo_pessoa(self, uid: str):
        """Clique em "Resumo da semana" de alguém da equipe (Claude, só por clique)."""
        p = next((x for x in self.store.equipe() if x["id"] == uid), None)
        if not p:
            return
        chave = "p:" + uid
        self._marcar(chave, "resumindo")
        self.on_change()
        try:
            try:
                t = self._call(f"window.__FIO.textosDe({json.dumps(uid)}, 1)", timeout=60) or {}
            except Exception:
                t = {}
            msgs = self._preparar(t.get("mensagens", []) if t.get("ok") else [])
            limite = time.time() - 7 * 86400
            msgs = sorted((m for m in msgs if float(m["ts"]) > limite), key=lambda m: float(m["ts"]))[-80:]
            linhas = [f"[{time.strftime('%d/%m %H:%M', time.localtime(float(m['ts'])))}] {m.get('label') or '?'}: "
                      f"{(m.get('text') or '')[:400]}" for m in msgs]
            entregas = []
            for k, c in self.store.data["seguidas"].items():
                for x in ((c.get("caderno") or {}).get("tarefas") or []):
                    if x.get("dono_id") == uid:
                        estado = "feita" if x.get("status") == "feita" else "aberta"
                        entregas.append(f"- {x['texto']} ({c.get('name', k)}; {estado}"
                                        + (f"; prazo {x['prazo']}" if x.get("prazo") else "") + ")")
            dados = (self.store.data.get("equipe_dados") or {}).get(uid) or {}
            for pr in dados.get("promessas") or []:
                entregas.append(f"- prometeu: {pr.get('texto')} (prazo {pr.get('prazo')}, {pr.get('label') or ''})")
            for e in dados.get("esperam") or []:
                entregas.append(f"- {e.get('de') or 'alguém'} espera resposta dela em {e.get('label') or '?'}: "
                                f"{(e.get('texto') or '')[:160]}")
            for e in dados.get("espera") or []:
                entregas.append(f"- ela espera resposta de {e.get('quem') or 'alguém'} em {e.get('label') or '?'}: "
                                f"{(e.get('texto') or '')[:160]}")
            r = claude.resumo_pessoa(self._nome(), p["nome"], "\n".join(linhas), "\n".join(entregas))
            if not any(x["id"] == uid for x in self.store.equipe()):
                return   # saiu da equipe enquanto o Claude escrevia
            d = self.store.data.setdefault("equipe_dados", {}).setdefault(uid, {})
            d["resumo"] = {"texto": r.get("texto"), "erro": r.get("_erro"), "t": time.time()}
            self.store.save()
        finally:
            self._marcar(chave, None)
            self.on_change()

    def _marcado(self, k: str) -> bool:
        return k in self.ocupado

    def _atualizar_mencoes(self) -> bool:
        try:
            r = self._call("window.__FIO.mentions(0, 40)", timeout=60)
        except Exception:
            return False
        if not r or not r.get("ok"):
            return False
        antigos = {m["ts"] for m in self.store.data["mencoes"]}
        matches = self._preparar(r.get("matches", []))
        primeira_vez = not self.store.data["mencoes"]
        self.store.set_mencoes(matches)
        # avisa só das novas de verdade: nada na primeira leitura (seriam as
        # antigas), nada com mais de 1 h, nada de conversa já acompanhada
        novos = [m for m in matches if m["ts"] not in antigos
                 and float(m["ts"]) > time.time() - 3600
                 and not self.store.seguindo(m.get("channel", ""), m.get("thread_ts"))]
        for m in ([] if primeira_vez else novos[:3]):
            # sem aviso na área de trabalho: o próprio Slack já avisa das menções
            self.store.evento(f"{m.get('userName', '?')} marcou você em {m.get('channelName', '?')}")
        return bool(matches)

    def _atualizar_pendencias(self) -> bool:
        me = self._me.get("userId")
        if not me:
            return False
        try:
            r = self._call("window.__FIO.meusTextos(1)", timeout=60) or {}
        except Exception:
            return False
        if not r.get("ok"):
            return False
        minhas = r.get("mensagens", [])
        for m in minhas:
            m["raw"] = m.get("text", "")
        minhas = self._preparar(minhas)

        def ler(ch, th, oldest, limite):
            try:
                x = self._call(f"window.__FIO.ler({json.dumps(ch)}, {json.dumps(th)}, {json.dumps(oldest)}, "
                               f"{int(limite)})", timeout=30)
            except Exception:
                return None
            time.sleep(0.4)  # devagar: é a sessão do seu Slack
            if not x or not x.get("ok"):
                return None
            return self._preparar(x.get("messages", []))

        antes = {x["key"]: x for x in (self.store.data.get("pendencias") or {}).get("voce") or []}
        cache = self.store.data.setdefault("pend_cache", {})
        # cache vazio (primeira vez): lê mais de uma vez só; depois, no máximo 8 leituras a cada ~2 min
        v = pendencias.Varredura(me, ler, cache, orcamento=25 if len(cache) < 5 else 8)
        p = v.rodar(self.store.data.get("recentes") or [], self.store.data.get("mencoes") or [], minhas,
                    set(self.store.data["seguidas"].keys()))
        p["promessas"] = pendencias.juntar_promessas(
            (self.store.data.get("pendencias") or {}).get("promessas") or [], p["promessas"], relidas=minhas)
        novas = {x["key"] for x in p["voce"]}
        limite = time.time() - pendencias.SETE_DIAS + 600
        seg = self.store.data["seguidas"]
        # saiu da lista porque você respondeu (e não porque passou a acompanhar ou ficou velho demais)
        respondidas = [self._titulo_item(x) for k, x in antes.items()
                       if k not in novas and float(x.get("ultima_ts") or 0) > limite
                       and x.get("channel") not in seg and f"{x.get('channel')}:{x.get('root')}" not in seg]
        self.store.set_pendencias(p, respondidas)
        return True

    def _lembretes(self, so_pessoais=False) -> bool:
        """Um lembrete por prazo ou retorno, mesmo que coincidam no mesmo ciclo."""
        agora = time.time()
        d = self.store.data
        av, feitos, adiados = d.setdefault("avisados", {}), d.get("feitos") or {}, d.setdefault("adiados", {})
        mudou = False
        proms = [] if so_pessoais else self.store.promessas_avulsas()
        for t in (d.get("pessoais") or {}).values():
            origem = t.get("origem") or {}
            proms.append({**t, "tipo": "minha", "label": origem.get("conv"),
                          "channel": origem.get("channel"), "thread_ts": origem.get("thread_ts")})
        ativas = {}
        for k, c in (() if so_pessoais else d["seguidas"].items()):
            analise = c.get("analise") or {}
            if analise.get("pendente_resposta"):
                chave = f"pend:{k}:" + js_hash(analise.get("pergunta") or analise.get("resumo") or "")
                ms = c.get("mensagens") or []
                if chave in adiados and (not ms or not ms[-1].get("eu")):
                    dm = (c.get("channel") or k).startswith("D")
                    ativas[chave] = next((m["ts"] for m in reversed(ms) if not m.get("eu")
                                         and (dm or m.get("mencionaMe"))), None)
            for t in analise.get("tarefas") or []:
                chave = f"tar:{k}:t{t['id']}" if t.get("id") is not None else f"tar:{k}:{js_hash(t.get('texto', ''))}"
                proms.append({"key": chave, "texto": t.get("texto"), "abrir": k,
                              "prazo": t.get("prazo"), "label": c.get("name"), "tipo": t.get("tipo")})
        avisadas = set()
        for pr in proms:
            ativas[pr["key"]] = None
            prazo = pr.get("prazo") or ""
            if "T" not in prazo or pr["key"] in feitos:
                continue
            a = adiados.get(pr["key"])
            if a and a.get("ate", 0) > agora:
                continue
            try:
                fim = dt.datetime.fromisoformat(prazo).timestamp()
            except ValueError:
                continue
            ak = "prom:" + pr["key"]
            if pr["key"].startswith("local:"):
                ak += ":" + prazo  # o horário corrigido merece um novo aviso
            if 0 < fim - agora <= 1800 and ak not in av:
                av[ak] = agora
                avisadas.add(pr["key"])
                mudou = True
                self._notificar((f"Você prometeu para as {_hhmm(prazo)}" if pr.get("tipo", "prometi") == "prometi"
                                 else f"Prazo às {_hhmm(prazo)}"),
                                f"{pr.get('texto', '')[:110]}" + (f" · {pr['label']}" if pr.get("label") else ""), "promessa",
                                abrir=pr.get("abrir") or (f"{pr['channel']}:{pr['thread_ts']}" if pr.get("thread_ts")
                                                          else pr.get("channel")))
        voltaram = []
        for key, a in list(adiados.items()):
            if so_pessoais and not key.startswith("local:"):
                continue
            if (key in feitos or (key.startswith(("pend:", "tar:", "local:")) and key not in ativas)
                    or (a.get("ts") and ativas.get(key) and float(ativas[key]) > float(a["ts"]))):
                adiados.pop(key, None)
                mudou = True
                continue
            ak = "adiado:" + key
            if a.get("ate", 0) <= agora and ak not in av:
                av[ak] = agora
                mudou = True
                if key not in avisadas:
                    voltaram.append(a)
            if a.get("ate", 0) < agora - 86400:
                adiados.pop(key, None)
                mudou = True
        if len(voltaram) == 1:
            a = voltaram[0]
            self._notificar("Voltou: " + (a.get("titulo") or "um item adiado"),
                            "Você tinha adiado até " + time.strftime("%H:%M", time.localtime(a["ate"])), "adiado")
            self.store.evento("Voltou: " + (a.get("titulo") or "item adiado"))
        elif voltaram:
            self._notificar(f"Voltaram {len(voltaram)} itens que você adiou",
                            " · ".join((a.get("titulo") or "?")[:40] for a in voltaram[:4]), "adiado")
            self.store.evento(f"Voltaram {len(voltaram)} itens adiados")
        for k in [k for k, t in av.items() if agora - t > 3 * 86400]:
            av.pop(k, None)
        return mudou

    def _atualizar_recentes(self) -> bool:
        try:
            r = self._call("window.__FIO.recentes(400)", timeout=120)
        except Exception:
            return False
        if not r or not r.get("ok"):
            return False
        self.store.set_recentes(r.get("conversas", []))
        try:
            s = self._call("window.__FIO.secoes()", timeout=30) or {}
            if s.get("ok"):
                self.store.set_secoes(s.get("secoes") or [])
        except Exception:
            pass
        return True

    def _notificar(self, titulo: str, corpo: str, tipo: str = "", abrir: Optional[str] = None):
        """Aviso na área de trabalho (só de tarefas). abrir = conversa ("C123" ou "C123:thread") que o
        botão "Abrir no Fio" do aviso abre."""
        if os.environ.get("FIO_SEM_AVISO") == "1":   # testes: nada de notificação na tela
            return
        cfg = self.store.config()
        if not cfg.get("avisos") or (tipo and not cfg.get("avisar_" + tipo, True)):
            return
        if sistema.WINDOWS:   # aviso do Windows, com o nome e o ícone do Fio (sem o botão "Abrir no Fio")
            sistema.aviso_windows(titulo, corpo)
            return
        cmd = ["notify-send", "-a", "Fio", "-i", "fio", "-h", "string:desktop-entry:fio", "-u", "normal"]
        if not abrir:
            try:
                subprocess.Popen(cmd + [titulo, corpo], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            except Exception:
                pass
            return

        def esperar():
            try:
                r = subprocess.run(cmd + ["-A", "abrir=Abrir no Fio", titulo, corpo],
                                   capture_output=True, text=True, timeout=2 * 3600)
                if "abrir" in (r.stdout or ""):
                    self.store.data["foco"] = {"chave": abrir, "t": time.time()}
                    self.on_change()
                    if self.apresentar:
                        self.apresentar()
            except Exception:
                pass
        threading.Thread(target=esperar, daemon=True).start()

    # ---- laço ---------------------------------------------------------------
    def rodar(self):
        while not self._stop.is_set():
            try:
                self.ciclo()
            except Exception:
                try:
                    self.store.set_slack_ok(False)
                    self.on_change()
                except Exception:
                    pass
            self._acordar.wait(self._cadencia)
            self._acordar.clear()

    def parar(self):
        self._stop.set()
        self._acordar.set()
        if self.cdp:
            self.cdp.close()
