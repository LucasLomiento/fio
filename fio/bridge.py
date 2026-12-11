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

from . import calendario, claude, pendencias
from .cdp import CDP, CDPError
from .chat import ChatMixin
from .store import Store

PORT = int(os.environ.get("FIO_SLACK_PORT", "9271"))
AGENT_JS = os.path.join(os.path.dirname(__file__), "pagejs", "agent.js")
VERSAO_AGENTE = 10

_MENTION = re.compile(r"<@([A-Z0-9]+)>")
_CHAN = re.compile(r"<#[A-Z0-9]+\|([^>]*)>")
_SPECIAL = re.compile(r"<!(here|channel|everyone)>")
_LINK = re.compile(r"<(https?://[^|>]+)(?:\|([^>]+))?>")
_HTML = {"&amp;": "&", "&lt;": "<", "&gt;": ">"}


_VAZIAS = set("a o as os um uma de da do das dos e em no na nos nas para pra pro por com que se ao à".split())


def _palavras(texto: str) -> set:
    return {w for w in re.findall(r"\w+", (texto or "").lower()) if len(w) > 2 and w not in _VAZIAS}


def _parecidas(a: set, b: set) -> bool:
    if not a or not b:
        return False
    return len(a & b) / min(len(a), len(b)) >= 0.6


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


class Bridge(ChatMixin):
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
                self._analisar_canal(k, primeira=True)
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
        ok = self._garantir_agente()
        self.store.set_slack_ok(bool(ok and self._me.get("hasToken")))
        if not ok:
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

        # 2) conversas já acompanhadas: há novidade?
        for k in list(self.store.data["seguidas"].keys()):
            try:
                if self._analisar_canal(k):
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

        # 4c) lembretes: promessa perto do prazo, item adiado que voltou
        try:
            if self._lembretes():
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

        # 6) reuniões de hoje (a cada ~10 min)
        if self._ciclos % max(1, int(600 / self._cadencia)) == 0:
            try:
                self.store.set_reunioes(calendario.reunioes_hoje())
                mudou = True
            except Exception:
                pass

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

    def analisar_agora(self, k: str):
        """Clique em "Ler agora com o Claude" (útil com a leitura automática desligada)."""
        c = self.store.data["seguidas"].get(k)
        if c:
            # relê do começo: o Claude vê o contexto e as últimas como "agora"
            c["mensagens"], c["last_ts"] = [], 0
            self._marcar(k, "lendo")
            threading.Thread(target=self._analisar_canal, args=(k, True, True), daemon=True).start()

    def _analisar_canal(self, k: str, primeira: bool = False, forcar: bool = False) -> bool:
        c = self.store.data["seguidas"].get(k)
        if not c:
            return False
        ch = c.get("channel") or k.split(":")[0]
        thread_ts = c.get("thread_ts")
        last = c.get("last_ts", 0) or 0
        if not c.get("mensagens"):
            # conversa sem mensagens guardadas (nova, ou de uma versão antiga do Fio): lê do começo
            last, primeira = 0, True
        try:
            h = self._call(f"window.__FIO.history({json.dumps(ch)}, {json.dumps(str(last))}, "
                           f"{json.dumps(thread_ts)})", timeout=40)
        except Exception:
            return False
        if not h or not h.get("ok"):
            return False
        msgs = self._preparar(h.get("messages", []))
        if not msgs:
            return False
        antes = list(c.get("mensagens", []))
        novas = self.store.juntar_mensagens(k, msgs)
        if not novas:
            self.store.atualizar_conversa(k, max(float(m["ts"]) for m in msgs), None, 0)
            return False
        if primeira and not antes:
            # primeira leitura: o grosso vira contexto, as últimas são o "agora"
            antes, novas = novas[:-15], novas[-15:]
        if not forcar and not self.store.config().get("claude_auto", True):
            # leitura automática desligada: guarda as mensagens e espera você pedir
            c["analise_pendente"] = True
            self.store.atualizar_conversa(k, max(float(m["ts"]) for m in msgs), None, len(novas))
            return True
        if not self._marcado(k):
            self._marcar(k, "lendo")
        c["analise_pendente"] = False
        c["analisado_ts"] = max(float(m["ts"]) for m in msgs)
        analise = claude.analisar_conversa(self._nome(), self._rotulo(c), antes[-40:], novas)
        self._marcar(k, None)
        maxts = max(float(m["ts"]) for m in msgs)
        if analise.get("_erro"):
            self.store.evento(f"Claude não leu {c.get('name', k)}: {analise['_erro'][:80]}", k)
            self.store.atualizar_conversa(k, maxts, None, len(novas))
            return True
        tarefas_antes = list((c.get("analise") or {}).get("tarefas") or [])
        ultima = novas[-1]
        analise["permalink"] = ultima.get("permalink")
        analise["ultima_msg"] = ultima.get("text", "")[:160]
        analise["ultima_de"] = ultima.get("userName")
        self.store.atualizar_conversa(k, maxts, analise, len(novas))
        de_outros = [m for m in novas if not m.get("eu")]
        if primeira:
            self.store.evento(f"Claude leu {c.get('name', k)}", k)
        elif de_outros:
            self.store.evento(f"{len(de_outros)} nova(s) em {c.get('name', k)}", k)
        if not primeira:
            self._avisar_tarefas_novas(k, c, tarefas_antes, analise.get("tarefas") or [])
        return True

    def _avisar_tarefas_novas(self, k: str, c: dict, antes: list[dict], agora: list[dict]):
        """Aviso só quando aparece uma tarefa que outra pessoa te passou. O Claude reescreve o
        texto das tarefas a cada leitura, então "nova" = não parece com nenhuma das que já
        existiam nem com as que já avisei nessa conversa (comparação por palavras)."""
        vistas = c.setdefault("tarefas_avisadas", [])
        conhecidas = [_palavras(t.get("texto", "")) for t in antes] + [set(v.split()) for v in vistas]
        novas = []
        for t in agora:
            w = _palavras(t.get("texto", ""))
            if not w or any(_parecidas(w, o) for o in conhecidas):
                continue
            conhecidas.append(w)
            vistas.append(" ".join(sorted(w)))
            if t.get("tipo") == "pediram":
                novas.append(t)
        del vistas[:-60]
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
            self._notificar("Nova tarefa: " + t.get("texto", "")[:90], detalhe, "tarefa")
        else:
            self._notificar(f"{len(novas)} tarefas novas em {nome}",
                            " · ".join(t.get("texto", "")[:50] for t in novas[:3]), "tarefa")
        self.store.evento(f"Tarefa nova em {nome}: " + novas[0].get("texto", "")[:80], k)
        self.store.save()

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
        novas = {x["key"] for x in p["voce"]}
        limite = time.time() - pendencias.SETE_DIAS + 600
        seg = self.store.data["seguidas"]
        # saiu da lista porque você respondeu (e não porque passou a acompanhar ou ficou velho demais)
        respondidas = [self._titulo_item(x) for k, x in antes.items()
                       if k not in novas and float(x.get("ultima_ts") or 0) > limite
                       and x.get("channel") not in seg and f"{x.get('channel')}:{x.get('root')}" not in seg]
        self.store.set_pendencias(p, respondidas)
        return True

    def _lembretes(self) -> bool:
        """Avisa 30 min antes do prazo de uma promessa sua, e quando um item adiado volta."""
        agora = time.time()
        d = self.store.data
        av, feitos, adiados = d.setdefault("avisados", {}), d.get("feitos") or {}, d.setdefault("adiados", {})
        mudou = False
        proms = list((d.get("pendencias") or {}).get("promessas") or [])
        for k, c in d["seguidas"].items():
            for t in (c.get("analise") or {}).get("tarefas") or []:
                proms.append({"key": f"tar:{k}:{js_hash(t.get('texto', ''))}", "texto": t.get("texto"),
                              "prazo": t.get("prazo"), "label": c.get("name"), "tipo": t.get("tipo")})
        for pr in proms:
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
            if 0 < fim - agora <= 1800 and ak not in av:
                av[ak] = agora
                mudou = True
                self._notificar((f"Você prometeu para as {_hhmm(prazo)}" if pr.get("tipo", "prometi") == "prometi"
                                 else f"Prazo às {_hhmm(prazo)}"),
                                f"{pr.get('texto', '')[:110]}" + (f" · {pr['label']}" if pr.get("label") else ""), "promessa")
        voltaram = []
        for key, a in list(adiados.items()):
            ak = "adiado:" + key
            if a.get("ate", 0) <= agora and ak not in av:
                av[ak] = agora
                mudou = True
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

    def _notificar(self, titulo: str, corpo: str, tipo: str = ""):
        if os.environ.get("FIO_SEM_AVISO") == "1":   # testes: nada de notificação na tela
            return
        cfg = self.store.config()
        if not cfg.get("avisos") or (tipo and not cfg.get("avisar_" + tipo, True)):
            return
        try:
            subprocess.Popen(
                ["notify-send", "-a", "Fio", "-i", "fio", "-h", "string:desktop-entry:fio", "-u", "normal", titulo, corpo],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
        except Exception:
            pass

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
