"""A ponte: fala com o Slack pela porta de depuração, injeta o agente na página,
lê as conversas acompanhadas e manda para o Claude; guarda tudo no Store e avisa.

Não usa nada além da sessão que o Slack já tem aberta (a sua). O token do Slack
nunca sai da página; a ponte recebe só o texto das mensagens, para o Claude ler.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import threading
import time
import traceback
from typing import Callable, Optional

import datetime as dt

from . import agentes, assumidas, caderno, calendario, claude, entregas, historico, itens as partes, pendencias, porprojeto, segredos, sistema
from .cdp import CDP, CDPError
from .chat import ChatMixin
from .consulta import ConsultaMixin
from .extras import ExtrasMixin
from .idioma import T, dia_mes
from .rotinas import RotinasMixin
from .store import Store

PORT = int(os.environ.get("FIO_SLACK_PORT", "9271"))
AGENT_JS = os.path.join(os.path.dirname(__file__), "pagejs", "agent.js")


def carregar_agente() -> tuple[str, str]:
    """O agent.js e a versão dele: o hash do próprio arquivo, posto no lugar do V de lá. Mudou o arquivo (ou o
    idioma do ✦), o Slack já aberto troca o agente (sem número para lembrar de subir)."""
    with open(AGENT_JS, encoding="utf-8") as f:
        src = f.read()
    # O nome do provedor é configuração, não parte da versão do script. Se entrar no hash,
    # mudar de IA desmonta o quadro inteiro do Fio no próximo ciclo do Slack.
    textos = {"seguir": T("Acompanhar com o Fio"), "seguindo": T("Acompanhando esta conversa com o Fio"),
              "semId": T("Não consegui identificar esta conversa"),
              "semTela": T("O Fio não respondeu. Clique de novo no botão Fio.")}
    src = re.sub(r"const TXT = \{.*?\};", lambda _: f"const TXT = {json.dumps(textos, ensure_ascii=False)};", src, count=1)
    versao = hashlib.sha1(src.encode("utf-8")).hexdigest()[:12]
    return src.replace('const V = "dev";', f"const V = {json.dumps(versao)};", 1), versao


_MENTION = re.compile(r"<@([A-Z0-9]+)>")
_CHAN = re.compile(r"<#[A-Z0-9]+(?:\|([^>]*))?>")
_SPECIAL = re.compile(r"<!(here|channel|everyone)(?:\|[^>]*)?>")
_SUB = re.compile(r"<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>")   # grupo de pessoas: o agente já pôs o "@devs" dele
_DATA = re.compile(r"<!date\^[^|>]*\|([^>]*)>")               # data do Slack: fica o texto dela
_LINK = re.compile(r"<(https?://[^|>]+)(?:\|([^>]+))?>")
_HTML = {"&lt;": "<", "&gt;": ">", "&amp;": "&"}   # &amp; por último: "&amp;lt;" é o "&lt;" que a pessoa escreveu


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
ENTENDER_ITENS, ENTENDER_CONVERSAS = 25, 8   # página de alguém da equipe: até onde vai uma leitura do Claude
FALHOU = 300           # depois de uma falha espera 5 min, 10, 20… (até 2 h)
FALHAS_MAX = 3         # tantas falhas seguidas: para de tentar sozinho (o "Ler agora" ainda tenta)
FALHAS_MAX_QUEDA = 8   # rede, tempo esgotado ou Claude sobrecarregado: espera mais, mas também tem um fim
SEM_CONTA = 600        # sem login no Claude: a leitura automática tenta de novo a cada 10 min
APP_POR_LEITURA = 20   # mensagens de app (alerta, CI) que vão numa leitura; as mais antigas contam como lidas


def _quando(prazo: str) -> str:
    try:
        d = dt.datetime.fromisoformat(prazo)
    except ValueError:
        return prazo
    hoje = dt.date.today()
    dia = (T("hoje") if d.date() == hoje else T("amanhã") if d.date() == hoje + dt.timedelta(days=1)
           else dia_mes(d))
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
    text = _SUB.sub(lambda m: m.group(1) or "@grupo", text)
    text = _DATA.sub(lambda m: m.group(1), text)
    text = _LINK.sub(lambda m: m.group(2) or m.group(1), text)
    for a, b in _HTML.items():
        text = text.replace(a, b)
    return text


_LOGADO: dict = {}   # linha do erro -> quando foi escrita (o mesmo erro a cada ciclo entra uma vez por hora)


def _log(onde: str, e: BaseException):
    """Erro que a ponte engoliu para seguir em frente: vai para o fio.log da pasta de dados (o mesmo do
    Windows). Até 1 MB; depois o antigo vira fio.log.1."""
    try:
        from .store import DATA_DIR
        q = traceback.extract_tb(e.__traceback__)[-1:]
        linha = f"{onde}: {type(e).__name__}: {e}"[:300] + (f" ({os.path.basename(q[0].filename)}:{q[0].lineno})"
                                                           if q else "")
        agora = time.time()
        if agora - _LOGADO.get(linha, 0) < 3600:
            return
        if len(_LOGADO) > 200:
            _LOGADO.clear()
        _LOGADO[linha] = agora
        os.makedirs(DATA_DIR, exist_ok=True)
        caminho = os.path.join(DATA_DIR, "fio.log")
        if os.path.exists(caminho) and os.path.getsize(caminho) > 1_000_000:
            sistema.trocar_arquivo(caminho, caminho + ".1")
        with open(caminho, "a", encoding="utf-8", errors="backslashreplace") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + linha + "\n")
    except Exception:
        pass


def _tem_texto(t) -> bool:
    """Sobra alguma palavra tirando os arquivos (📎) e os links?"""
    limpo = re.sub(r"https?://\S+", " ", "\n".join(x for x in str(t or "").splitlines() if not x.strip().startswith("📎")))
    return bool(re.search(r"\w{2,}", limpo))


class Bridge(ChatMixin, ExtrasMixin, ConsultaMixin, RotinasMixin):
    _diretas_vistas: Optional[dict] = None   # direta ou grupo -> a última mensagem na consulta anterior (_novidades)
    _marcas_vistas: Optional[dict] = None    # canal (ou "threads") -> quantas marcações não lidas havia
    _procurar_mencao = 0                     # marcaram você: ciclos que ainda procuram a mensagem (a busca demora)
    _quer_rapida = False                     # varredura de pendências já, com as suas mensagens da última busca
    _minhas: Optional[list] = None           # as suas mensagens na última varredura completa
    _lendo_fila = False                      # o Claude está lendo a fila de conversas (numa thread à parte)

    def __init__(self, store: Store, on_change: Optional[Callable[[], None]] = None):
        self.store = store
        self.on_change = on_change or (lambda: None)
        self.cdp: Optional[CDP] = None
        self._me: dict = {}
        self.conferiu = False                  # já tentou falar com o Slack nesta abertura (antes disso, "Conferindo…")
        self.sem_login = False                 # a página do Slack está aberta, mas sem sessão (Conexões pede o login)
        self._avisou_conta = False             # já avisou que o Claude pede login (um aviso até ele voltar a ler)
        self._stop = threading.Event()
        self._cadencia = float(os.environ.get("FIO_CADENCIA", "20"))  # segundos entre ciclos
        self._agent_src, self._versao_agente = carregar_agente()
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
        self._depois_ler: dict = {}            # conversa -> modo pedido por clique durante uma leitura dela
        self.abrir_aviso: Optional[Callable[[str], None]] = None   # o clique num aviso da área de trabalho
        self.pedido_do_slack: Optional[Callable[[dict], None]] = None   # clique na lista do Fio dentro do Slack
        self.mensagem_da_tela: Optional[Callable[[str], None]] = None  # o que a tela do Fio dentro do Slack pede
        self._sessao = ""                     # muda a cada conexão: a tela aberta no Slack se liga de novo
        self._placar: Optional[dict] = None    # o que aparece na barra do Slack (definir_placar)
        self._placar_la = False                # tem um placar desenhado lá
        self._placar_novo = threading.Event()
        self._buscado: dict[str, float] = {}  # conversa acompanhada -> quando o Fio olhou por último
        self._latest_visto: dict = {}           # conversa -> o "latest" do canal na última busca
        self._quer_equipe = True
        self._equipe_tentou: dict = {}         # pessoa -> quando o Fio tentou atualizar por último
        self._equipe_so: set = set()           # só estas pessoas na próxima atualização (acabaram de entrar)
        self._equipe_rodando = False
        self._projetos_falhou = 0.0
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
            self.cdp.on_event(self._evento_do_slack)
            self._sessao = os.urandom(6).hex()
            # sem Runtime.enable: o Runtime.evaluate não precisa dele, e ele mandaria cada console.log do Slack
            self.cdp.call("Page.enable")
            # injeta agora e também em toda navegação futura
            try:
                self.cdp.call("Page.addScriptToEvaluateOnNewDocument", {"source": self._agent_src})
            except CDPError:
                pass
            return True
        except Exception:
            self._largar_cdp()
            return False

    # ---- o placar na barra do topo do Slack ----------------------------------
    def definir_placar(self, dados):
        """O que a janela contou (None: desligado nos Ajustes)."""
        self._placar = dados if isinstance(dados, dict) else None
        self._placar_novo.set()

    def _vigiar_placar(self):
        # fora do ciclo, que pode demorar numa consulta ao Slack: o placar some do Slack se o Fio ficar 90 s
        # sem renovar, para não mostrar um número velho depois que ele fecha
        while not self._stop.is_set():
            self._placar_novo.wait(30)
            self._placar_novo.clear()
            self._mostrar_placar()

    def _mostrar_placar(self, timeout: float = 8):
        cdp, dados = self.cdp, self._placar
        if not cdp or not cdp._alive or (dados is None and not self._placar_la):
            return
        try:
            # por onde o clique na lista chega aqui; some quando o Slack recarrega, e repetir não muda nada
            cdp.call("Runtime.addBinding", {"name": "__fioPedido"}, timeout=timeout)
            cdp.evaluate(f"window.__FIO && window.__FIO.placar && window.__FIO.placar({json.dumps(dados)}, "
                         f"{json.dumps(self._sessao)})",
                         await_promise=False, timeout=timeout)
            self._placar_la = dados is not None
        except Exception:
            pass   # o Slack caiu ou travou: na próxima volta

    def despedir(self):
        """O Fio vai fechar: tira o placar do Slack."""
        self.parar_consulta()
        self.limpar_consulta()
        self._placar = None
        self._mostrar_placar(timeout=1)

    def _evento_do_slack(self, metodo: str, p: dict):
        # roda na thread que lê o Slack: só repassa
        if metodo == "Page.loadEventFired":
            self._placar_novo.set()   # o Slack recarregou: o placar volta logo
        if metodo == "Runtime.bindingCalled" and p.get("name") == "__fioTela" and self.mensagem_da_tela:
            self.mensagem_da_tela(p.get("payload") or "")
        if metodo != "Runtime.bindingCalled" or p.get("name") != "__fioPedido" or not self.pedido_do_slack:
            return
        pedido = json.loads(p.get("payload") or "null")
        if isinstance(pedido, dict):
            self.pedido_do_slack(pedido)

    def _largar_cdp(self):
        """Fecha a conexão que falhou: aberta, a sessão do DevTools e a thread que lê ficariam vivas para sempre.
        Um envio que ainda espera resposta nela termina antes (senão ele daria erro e a mensagem iria duas vezes)."""
        if self.cdp:
            self.cdp.fechar_quando_livre()
        self.cdp = None

    def idioma_mudou(self):
        """Os textos do ✦ dentro do Slack: o próximo ciclo troca o agente pela versão no idioma novo."""
        self._agent_src, self._versao_agente = carregar_agente()

    def _garantir_agente(self) -> bool:
        with self._con_lock:
            return self._garantir_agente_()

    def _garantir_agente_(self) -> bool:
        if not self.cdp or not self.cdp._alive:
            self._largar_cdp()
            if not self._conectar():
                return False
        try:
            # o agente desta versão já está lá; injetado antes de a página existir (o Slack recarregou),
            # ainda não pôs o ✦ e o item do menu: liga agora
            tem = self.cdp.evaluate(f"(() => {{ const f = window.__FIO; if (!f || f.v !== "
                                    f"{json.dumps(self._versao_agente)}) return false; "
                                    f"if (!f.iniciado && f._iniciar) f._iniciar(); return true; }})()",
                                    await_promise=False, timeout=8)
            if not tem:
                self.cdp.evaluate(self._agent_src, await_promise=False, timeout=10)
                self._placar_novo.set()   # o agente novo começa sem o placar
            seguir, seguindo = T("Acompanhar com o Claude"), T("Acompanhando esta conversa com o Claude")
            me = self.cdp.evaluate(f"window.__FIO.rotulos({json.dumps(seguir)}, {json.dumps(seguindo)}); "
                                   "window.__FIO.me()", await_promise=False, timeout=8) or {}
            if not me.get("userId") or not me.get("hasToken") or me.get("erroLogin"):
                # saiu da conta, a sessão venceu ou o Slack recusou o token: o que ficou da sessão anterior não
                # vale mais. Nada a ler, e Conexões pede para entrar na conta
                self._me = {**self._me, "hasToken": False}
                self.sem_login = True
                return False
            self.sem_login = False
            if not self._me.get("hasToken") and me["userId"] == self._me.get("userId"):
                self._me = {**self._me, "hasToken": True}   # entrou de novo com a mesma conta
            if me["userId"] != self._me.get("userId"):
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
            return True
        except Exception:
            self._largar_cdp()
            return False

    def _call(self, expr: str, timeout: float = 25):
        return self.cdp.evaluate(expr, await_promise=True, timeout=timeout)

    # ---- nomes --------------------------------------------------------------
    def _resolver(self, texts: list[str], timeout=25) -> dict:
        ids = sorted({m for t in texts for m in _MENTION.findall(t or "")})
        if not ids:
            return {}
        try:
            return self._call(f"window.__FIO.names({json.dumps(ids)})", timeout=timeout) or {}
        except Exception:
            return {}

    def _preparar(self, msgs: list[dict], *, timeout=25) -> list[dict]:
        nomes = [m.get("text", "") for m in msgs] + [p.get("text") or "" for m in msgs for p in m.get("partilha") or []]
        names = self._resolver(nomes, timeout=timeout)
        eu = self._me.get("userId")
        for m in msgs:
            m["eu"] = bool(eu and m.get("user") == eu)
            marquei = m["eu"] and sorted(set(_MENTION.findall(m.get("text") or "")) - {eu})
            if marquei:
                m["marquei"] = marquei   # de quem a sua pergunta espera resposta
            # O Slack às vezes substitui o link por um rótulo. Guarde o destino antes de expandir.
            if "|" in m.get("text", "") and entregas.links(m["text"]):
                m.setdefault("comentario", m["text"])
            m["text"] = _expand(m.get("text", ""), names)
            for p in m.get("partilha") or []:
                p["raw"], p["text"] = p.get("text") or "", _expand(p.get("text") or "", names)
        return msgs

    # ---- pedidos vindos do app ------------------------------------------------
    def pedir_seguir(self, channel: str, ts: Optional[str] = None,
                     thread_ts: Optional[str] = None, silencioso: bool = False, passada: Optional[dict] = None):
        """Pedido vindo do app (link copiado, botão no painel).
        Roda no próximo ciclo, que é adiantado. Silencioso (boas-vindas): sem aviso e sem pular para a conversa.
        passada: como o trabalho chegou a você, quando a própria conversa não mostra (assumidas.py)."""
        with self._fila_lock:
            self._fila.append({"channel": channel, "ts": ts, "thread_ts": thread_ts, "silencioso": silencioso, "passada": passada})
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
            memoria = caderno.texto(c["caderno"], k, self.store.data["feitos"], self._nome()) if c.get("caderno") else ""
            r = claude.perguntar(self._nome(), self._rotulo(c), c.get("mensagens", []),
                                 c.get("analise"), c.get("chat", []), pergunta.strip(), memoria=memoria,
                                 resumo_chat=c.get("resumo_chat") or "")
            if r.get("_erro"):
                _log("pergunta ao Claude", RuntimeError(r["_erro"]))
                self.store.chat_add(k, "claude", T("Não consegui responder agora: {motivo}.", motivo=claude.explicar(r["_erro"])),
                                    erro=True)
            else:
                self.store.chat_add(k, "claude", r.get("texto") or T("(sem resposta)"), resumo_chat=r.get("resumo_chat"))
        finally:
            self._marcar(k, None)

    # ---- pendências: o nome que aparece na atividade ---------------------------------
    @staticmethod
    def _titulo_item(x: dict) -> str:
        de = x.get("de") or x.get("quem") or ""
        if x.get("tipo") == "mencao":
            return f"{de} em {x.get('label') or '?'}"
        return x.get("label") or de or "?"

    # ---- seu jeito de escrever -----------------------------------------------
    def aprender_estilo(self):
        """Lê as suas mensagens (só leitura), o Claude estuda e guarda um guia do
        seu jeito de escrever; daí em diante toda resposta sugerida segue o guia."""
        if self._aprendendo or not self.cdp:
            return
        pausa = self.store.data.get("claude_pausa") or {}
        if pausa.get("conta") and float(pausa.get("ate") or 0) > time.time():
            # sem login no Claude: nem lê as centenas de mensagens que ele não vai poder estudar
            self.store.evento(claude.explicar(pausa["erro"]) if pausa.get("erro") else
                              T("Instale o Claude Code para criar o guia de escrita") if pausa.get("instalar")
                              else T("Entre na sua conta do Claude para criar o guia de escrita"))
            self.on_change()
            return
        self._aprendendo = True
        try:
            self._marcar("__estilo", T("lendo as suas mensagens"))
            r = self._call("window.__FIO.meusTextos(6)", timeout=180) or {}
            if not r.get("ok"):
                _log("ler as suas mensagens", RuntimeError(str(r.get("error"))))
                self.store.evento(T("Não consegui ler as suas mensagens no Slack. Tente de novo daqui a pouco."))
                return
            msgs = [m for m in self._preparar(r.get("mensagens", [])) if len(m["text"].strip()) >= 2]
            if len(msgs) < 10:
                self.store.evento(T("Poucas mensagens suas para aprender o seu jeito de escrever"))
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
                self._marcar("__estilo", T("lendo o contexto das respostas ({i}/{total})", i=i + 1, total=len(escolhidas)))
                try:
                    a = self._call(f"window.__FIO.anterior({json.dumps(m['channel'])}, {json.dumps(m['ts'])}, "
                                   f"{json.dumps(m.get('thread_ts'))})", timeout=20)
                except Exception:
                    a = None
                if a and a.get("text"):
                    ctx = _expand(a["text"], self._resolver([a["text"]]))
                    pares.append({"de": a.get("userName"), "contexto": ctx, "resposta": m["text"], "tipo": m["tipo"]})
                time.sleep(0.8)  # devagar, para não esbarrar no limite de chamadas do Slack
            self._marcar("__estilo", T("o Claude está estudando {n} mensagens suas", n=len(msgs)))
            res = claude.aprender_estilo(self._nome(), msgs, pares)
            if res.get("_erro") or not res.get("guia"):
                _log("estudar o seu jeito", RuntimeError(str(res.get("_erro"))))
                self.store.evento(T("O Claude não conseguiu estudar o seu jeito: {motivo}", motivo=claude.explicar(res.get("_erro") or "")))
                return
            exemplos = [pares[i - 1] for i in res.get("exemplos", []) if 1 <= i <= len(pares)][:12]
            if len(exemplos) < 6:  # completa com pares reais se o Claude escolheu poucos
                exemplos += [p for p in pares if p not in exemplos][: 8 - len(exemplos)]
            estilo = {"guia": res["guia"].strip(), "idiomas": res.get("idiomas"), "frases": res.get("frases", [])[:15],
                      "exemplos": exemplos, "n_mensagens": len(msgs), "n_pares": len(pares),
                      "desde": min(float(m["ts"]) for m in msgs), "atualizado": time.time(), "editado": False}
            self.store.set_estilo(estilo)
            claude.definir_estilo(estilo)
            self.store.evento(T("Aprendi o seu jeito de escrever ({n} mensagens)", n=len(msgs)))
        except Exception as e:
            _log("aprender o seu jeito", e)   # o texto técnico fica só no fio.log
            self.store.evento(T("Não consegui criar o guia de escrita agora. Tente de novo daqui a pouco."))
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
        self.store.evento(T("Apaguei o que tinha aprendido do seu jeito de escrever"))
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
        # thread de mais de 7 dias num canal acompanhado: o canal só olha as threads da última semana, então
        # ela ganha o acompanhamento dela (e as respostas saem do caderno do canal, ver _coletar)
        antiga = (bool(thread_ts) and k_existente not in self.store.data["seguidas"]
                  and time.time() - float(thread_ts) > 7 * 86400)
        if self.store.seguindo(ch, thread_ts) and not antiga:
            if not p.get("silencioso"):
                self._focar(k_existente if k_existente in self.store.data["seguidas"] else ch)
            return False
        try:
            nome = self._call(f"window.__FIO.channelName({json.dumps(ch)})") or ch
        except Exception:
            nome = ch
        k = self.store.seguir(ch, nome, thread_ts=thread_ts, titulo=titulo, passada=p.get("passada"))
        if k and not p.get("silencioso"):
            self._focar(k)
        # a coleta e a primeira leitura ficam para o passo 2 (_acompanhar), na frente das outras e dentro do
        # limite de leituras por ciclo: acompanhar várias conversas de uma vez não trava o ciclo
        return bool(k)

    def _focar(self, k: str):
        # a janela do Fio abre direto nesta conversa
        self.store.data["foco"] = {"chave": k, "t": time.time()}
        self.on_change()

    # ---- um ciclo -----------------------------------------------------------
    # Pondo a lista em dia: {passo, n, de, lista}, do momento em que o Slack conecta (ou o computador acorda) até a varredura
    # ler tudo o que faltava. A janela mostra que está lendo e de quando é a lista que ainda está na tela.
    volta: Optional[dict] = None
    _fim_ciclo, _giros, _faltou = 0.0, 0, False
    _PASSOS = ("seguidas", "mencoes", "recentes", "pendencias")

    def ciclo(self):
        with self._ciclo_lock:
            try:
                self._ciclo()
            except Exception:
                self.volta = None
                raise
            finally:
                self._fim_ciclo = time.time()

    def _comecar_volta(self):
        self._giros, self._faltou = 0, False
        self._quer_recentes = self._quer_pendencias = True
        self._procurar_mencao = max(1, self._procurar_mencao)
        self.volta = {"passo": self._PASSOS[0], "n": 1, "de": len(self._PASSOS), "lista": (self.store.data.get("pendencias") or {}).get("atualizado")}

    def _na_volta(self, passo: str):
        """A janela mostra o passo que começa e o que o anterior já trouxe."""
        if self.volta:
            self.volta = {**self.volta, "passo": passo, "n": self._PASSOS.index(passo) + 1}
            self.on_change()

    def _fechar_volta(self):
        """Ficou conversa por ler (há um limite por vez, para não pesar no Slack): segue nos próximos ciclos."""
        if self.volta and self._faltou and self._giros < 5:
            self._giros, self._quer_rapida = self._giros + 1, True
        else:
            self.volta = None

    def _ciclo(self):
        agora = self._inicio_ciclo = time.time()
        dia = dt.datetime.fromtimestamp(agora).astimezone()
        ok = self._garantir_agente()
        self.conferiu = True
        conectou = self.store.set_slack_ok(bool(ok and self._me.get("hasToken"))) and ok
        if not ok:
            self.volta = None
        elif conectou or (self._fim_ciclo and agora - self._fim_ciclo > 600):   # abriu agora, ou o computador dormiu
            self._comecar_volta()
        if conectou:
            # acabou de conectar: a janela sabe já, antes dos passos demorados. A hora de antes da queda não vale
            # (a barra diria "sem resposta" até o fim do ciclo): com 0 ela mostra "Slack conectado"
            self.store.data["ultimo_ciclo"] = 0
            self.on_change()
        if not ok:
            mudou = bool(self.store.data.get("pessoais")) and self._lembretes(so_pessoais=True)
            if self._passo("rotinas", self._avisar_rotinas) or mudou:
                self.store.save()
            self.on_change()
            return
        self._ver_agenda(agora, dia)
        mudou = False
        # o ciclo conta já: um passo que falhe não faz os passos "a cada N ciclos" rodarem em todo ciclo
        n, self._ciclos = self._ciclos, self._ciclos + 1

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
            except Exception as e:
                _log("acompanhar uma conversa", e)

        try:
            if self._ver_notas():
                mudou = True
        except Exception as e:
            _log("as suas notas", e)

        # 2) conversas acompanhadas: traz o que é novo (sem Claude) e lê com o Claude quando o ritmo deixa
        try:
            if self._acompanhar(self._novidades()):
                mudou = True
                self.on_change()   # quem espera você aparece já, sem esperar os passos seguintes
        except Exception as e:
            _log("conversas acompanhadas", e)

        # 3) menções a mim (a cada 3 ciclos, ou já quando o Slack conta uma nova)
        if n % 3 == 0 or self._procurar_mencao > 0:
            self._procurar_mencao = max(0, self._procurar_mencao - 1)
            self._na_volta("mencoes")
            if self._passo("menções", self._atualizar_mencoes):
                mudou = True

        # 4) conversas recentes (a cada ~2 min, quando o painel pede ou quando chega mensagem direta)
        if self._quer_recentes or n % 6 == 0:
            self._quer_recentes = False
            self._na_volta("recentes")
            if self._passo("conversas recentes", self._atualizar_recentes):
                mudou = True

        # 4b) o que espera você / o que você espera / suas promessas (sem o Claude, a cada ~2 min). Chegou mensagem
        # direta ou marcação: já, sem buscar de novo as suas mensagens
        completa = self._quer_pendencias or n % 6 == 0
        if completa or self._quer_rapida:
            self._quer_pendencias = self._quer_rapida = False
            self._na_volta("pendencias")
            if self._passo("pendências", self._atualizar_pendencias if completa
                           else lambda: self._atualizar_pendencias(rapida=True)):
                mudou = True

        # 4d) modo líder: as pessoas da equipe (a cada ~5 min, ou logo que alguém entra), numa linha à parte
        try:
            if (self.store.config().get("modo_lider") and self.store.equipe() and not self._equipe_rodando
                    and (self._quer_equipe or n % max(1, int(300 / self._cadencia)) == 0)):
                so, self._quer_equipe = (self._equipe_so or None), False
                self._equipe_so = set()
                self._equipe_rodando = True
                threading.Thread(target=self._atualizar_equipe, args=(so,), daemon=True).start()
        except Exception as e:
            _log("equipe", e)

        # 4c) lembretes: promessa perto do prazo, item adiado que voltou, "me lembre se ninguém responder"
        try:
            if self._lembretes():
                mudou = True
        except Exception as e:
            _log("lembretes", e)
        try:
            if self._ver_cobrancas():
                mudou = True
        except Exception as e:
            _log("lembretes de resposta", e)

        if self._passo("rotinas", self._avisar_rotinas):
            mudou = True

        # 4e) uma vez por dia: tira das marcações de feito o que não volta mais a aparecer
        if getattr(self, "_limpou_em", None) != dia.date():
            self._limpou_em = dia.date()
            if self._passo("limpeza", self.store.limpar_feitos):
                mudou = True

        # 5) seu jeito de escrever: aprende sozinho na primeira vez (e tenta de novo a cada hora se falhar)
        cfg = self.store.config()
        if (not self._aprendendo and self.store.get_estilo() is None
                and cfg.get("boas_vindas") and cfg.get("estilo_auto") and cfg.get("claude_auto")
                and time.time() - self._estilo_tentado > 3600):
            self._estilo_tentado = time.time()
            threading.Thread(target=self.aprender_estilo, daemon=True).start()

        self._ver_lido()
        # Atividade nova sem outra mudança (mensagem enviada, guia pronto) também vai para o disco: fechar o Fio
        # logo depois não a perde. Pela hora do último evento (a lista tem teto, o tamanho para de mudar)
        ev = (self.store.data.get("eventos") or [None])[-1]
        t_ev = ev.get("t") if isinstance(ev, dict) else None
        if t_ev != getattr(self, "_evento_gravado", None):
            self._evento_gravado, mudou = t_ev, True
        if mudou:
            self._passo("gravar o estado", self.store.save)
        self._fechar_volta()
        self.on_change()

    # ---- agenda: o app Google Calendar do Slack ------------------------------
    _agenda_rodando, _dia_agenda, _proxima_agenda = False, None, 0

    def _ver_agenda(self, agora: float, dia: dt.datetime):
        """Hoje, sozinho: a cada 10 min, na virada do dia e quando o fuso do computador muda. Numa linha à parte,
        para as pendências não esperarem o app responder."""
        referencia = (dia.date(), dia.utcoffset())
        if self._agenda_rodando or (referencia == self._dia_agenda and agora < self._proxima_agenda):
            return
        self._dia_agenda, self._proxima_agenda = referencia, agora + 600
        self._agenda_rodando = True
        threading.Thread(target=self._atualizar_agenda, args=(dia.date(),), daemon=True).start()

    def _pedir_agenda(self, dia: dt.date, clique=False) -> dict:
        de, ate = calendario.limites(dia)
        pedido = {"canal": (self.store.data.get("agenda") or {}).get("canal"), "dia": dia.isoformat(),
                  "de": int(de), "ate": int(ate), "hoje": dt.date.today().isoformat(), "clique": clique}
        return self._call(f"window.__FIO.agenda({json.dumps(pedido)})", timeout=45) or {}

    def _atualizar_agenda(self, dia: dt.date):
        try:
            r = self._pedir_agenda(dia)
            if not r.get("ok"):
                raise RuntimeError(r.get("error") or "sem resposta")
            if r.get("ausente"):
                self.store.set_reunioes([], "ausente", r.get("canal"))
            elif not r.get("ocupada"):
                self.store.set_reunioes(calendario.ler(r.get("itens"), dia), "ok", r.get("canal"))
            elif r.get("itens") is not None and not self._agenda_de_hoje(dia):
                # a tela do app está em outro dia: a mensagem da manhã dele serve de começo
                self.store.set_reunioes(calendario.ler(r["itens"], dia), "ok", r.get("canal"))
            else:
                self._proxima_agenda = time.time() + 60
                if not self._agenda_de_hoje(dia):
                    self.store.set_reunioes([], "erro", r.get("canal"))
        except Exception as e:
            _log("agenda", e)
            self._proxima_agenda = time.time() + 60
            self.store.set_reunioes([], "erro")
        finally:
            self._agenda_rodando = False
        self.on_change()

    def _agenda_de_hoje(self, dia: dt.date) -> bool:
        """Já houve uma leitura boa neste dia? (uma falha depois dela não a desfaz)"""
        return float((self.store.data.get("agenda") or {}).get("atualizada") or 0) >= calendario.limites(dia)[0]

    def agenda_dia(self, dia: str) -> dict:
        """Clique em Amanhã ou em outra data, em Meu dia."""
        try:
            d = dt.date.fromisoformat(dia)
            r = self._pedir_agenda(d, clique=True)
        except Exception as e:
            _log("agenda de outro dia", e)
            return {"ok": False}
        if not r.get("ok") or r.get("ausente"):
            return {"ok": False}
        return {"ok": True, "eventos": calendario.ler(r.get("itens"), d)}

    def _ver_lido(self):
        """"Slack lido": a última resposta boa do Slack, contada na página. Sem rede, a hora para e a barra avisa.
        Se ele respondeu neste ciclo, vale a hora de agora: o Claude lendo (sem chamar o Slack) não é o Slack parado."""
        try:
            lido = float(self._call("window.__FIO.me().ultimoOk || 0", timeout=8) or 0) / 1000
        except Exception:
            lido = 0
        if lido:
            inicio = getattr(self, "_inicio_ciclo", None)
            self.store.data["ultimo_ciclo"] = time.time() if inicio and lido >= inicio - 1 else lido

    @staticmethod
    def _passo(nome: str, fn) -> bool:
        """Um passo do ciclo: se falhar, fica no fio.log e o ciclo segue (os avisos e o resto ainda rodam)."""
        try:
            return bool(fn())
        except Exception as e:
            _log(nome, e)
            return False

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
            depois = False
            try:
                self._coletar(k)
                if c.get("caderno") is None and not c.get("analise"):
                    depois = self._ler(k, "primeira", forcar=True) is None
                else:
                    depois = self._ler(k, "novas", forcar=True) is None
            finally:
                if not depois:   # None: roda no fim da leitura em curso, que tira o "lendo"
                    self._marcar(k, None)
                    self.on_change()
        threading.Thread(target=rodar, daemon=True).start()

    def reler_zero(self, k: str):
        """Refaz "do que se trata" e as decisões lendo as últimas mensagens; as tarefas ficam."""
        if k not in self.store.data["seguidas"]:
            return
        self._marcar(k, "lendo")

        def rodar():
            depois = False
            try:
                depois = self._ler(k, "zero", forcar=True) is None
            finally:
                if not depois:   # None: roda no fim da leitura em curso, que tira o "lendo"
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
                self.store.evento(T("Reaberta: {tarefa}", tarefa=t["texto"][:80]), k)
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
                                      "pergunta_ts", "prioridade", "permalink", "ultima_msg", "ultima_de")}
        c["analise"] = caderno.visao(c["caderno"], k, self._me.get("userId"), base)

    # ---- as suas notas: a conversa com você mesmo no Slack ----------------------
    def _ver_notas(self) -> bool:
        """Acompanha a sua conversa com você mesmo, sem você pedir (dá para desligar em Ajustes)."""
        me, seg = self._me.get("userId"), self.store.data["seguidas"]
        ch = next((r["id"] for r in self.store.data.get("recentes") or [] if r.get("eu") or (me and r.get("user") == me)), None)
        if not self.store.config().get("notas", True):
            k = next((k for k, c in seg.items() if c.get("notas")), None)
            if k:
                self.store.parar(k)
            return bool(k)
        if not ch:
            return False
        nova = ch not in seg and bool(self.store.seguir(ch, T("Suas notas")))
        c = seg[ch]
        mudou = nova or not c.get("notas") or c.get("name") != T("Suas notas")
        c["notas"], c["name"] = True, T("Suas notas")   # no idioma de agora
        return mudou

    def _projetos_das_notas(self, c: dict) -> list[str]:
        """Os nomes que o Claude pode reconhecer numa nota: os que você já usou, as conversas acompanhadas, as pastas das
        rotinas e os canais recentes. Só nomes."""
        d, nomes = self.store.data, []
        nomes += [t.get("projeto") for t in (c.get("caderno") or {}).get("tarefas") or []]
        nomes += [x.get("name") for x in d["seguidas"].values() if not x.get("notas")]
        for r in (d.get("rotinas") or {}).values():
            for p in (r.get("projetos") or []) if isinstance(r, dict) else []:
                pasta = p.get("pasta") if isinstance(p, dict) else p
                nomes.append(os.path.basename(str(pasta or "").rstrip("/\\")))
        nomes += [r.get("label") for r in (d.get("recentes") or [])[:40] if r.get("tipo") in ("canal", "privado")]
        limpos = [str(n).lstrip("#").strip() for n in nomes if n and not str(n).startswith("@")]
        return list(dict.fromkeys(n for n in limpos if n))[:60]

    def _novidades(self) -> Optional[dict]:
        """A consulta leve de todo ciclo (sem Claude): a última mensagem de cada conversa, para _acompanhar. O que
        pode esperar você (mensagem direta nova, marcação nova) entra em Responder neste ciclo mesmo."""
        try:
            r = self._call("window.__FIO.ultimas()", timeout=30) or {}
            if not r.get("ok"):
                return None
        except Exception:
            return None
        diretas, marcas = r.get("diretas") or {}, r.get("marcas") or {}
        antes, self._diretas_vistas = self._diretas_vistas, diretas
        if antes is not None and any(ts and ts != antes.get(ch) for ch, ts in diretas.items()):
            self._quer_recentes = self._quer_rapida = True
        antes, self._marcas_vistas = self._marcas_vistas, marcas
        if antes is not None and any(q > antes.get(ch, 0) for ch, q in marcas.items()):
            self._procurar_mencao = 4   # a busca do Slack pode levar um minuto para achar a mensagem
        return r.get("ultimas")

    def _ver_esperando(self, c: dict) -> bool:
        """Atualiza quem espera você na conversa acompanhada, com o que o Claude ainda não leu."""
        with self.store._lock:   # o ciclo e a leitura do Claude passam por aqui
            ch, th = c.get("channel") or "", c.get("thread_ts")
            novo = pendencias.esperando(c, visto=pendencias.vistos(self.store.data.get("feitos") or {})
                                        .get(f"pend:{ch}:{th}" if th else f"pend:{ch}"))
            if novo == c.get("esperando"):
                return False
            c["esperando"] = novo
            return True

    def _coletar(self, k: str, inteira: bool = False) -> int:
        """Traz as mensagens novas de uma conversa acompanhada (sem Claude). Devolve quantas (novas ou editadas).
        inteira: olha já as threads da semana (o agente faz isso só a cada 2 min)."""
        c = self.store.data["seguidas"].get(k)
        if not c:
            return 0
        ch = c.get("channel") or k.split(":")[0]
        th = c.get("thread_ts")
        last = 0 if not c.get("mensagens") else (c.get("last_ts", 0) or 0)
        if c.get("notas"):   # só as notas da última semana para cá: as antigas já tiveram a sua vez
            last = max(float(last), float(c.get("adicionado") or time.time()) - pendencias.SETE_DIAS)
        # canal: até onde as respostas de cada thread já foram lidas (resposta nova em thread antiga não se perde)
        conhecidas = {} if th else dict(c.get("threads") or {})
        abertas = set()
        if not th and last and not c.get("notas"):
            # Guarde o ponteiro da thread enquanto o pedido estiver em aberto. Uma mensagem nova
            # no canal pode adiantar last_ts para além de uma resposta a um pedido de semanas atrás.
            for t in (c.get("caderno") or {}).get("tarefas") or []:
                o = t.get("origem") or {}
                raiz = o.get("thread_ts") or o.get("ts")
                if (raiz and t.get("status") == "aberta" and f"{ch}:{raiz}" not in self.store.data["seguidas"]
                        and not caderno.feita(k, t, self.store.data["feitos"])):
                    abertas.add(raiz)
                    conhecidas.setdefault(raiz, str(last))
        extra = ", true" if inteira else ""
        if abertas:
            extra = f", {json.dumps(inteira)}, {json.dumps(sorted(abertas))}"
        try:
            h = self._call(f"window.__FIO.history({json.dumps(ch)}, {json.dumps(str(last))}, "
                           f"{json.dumps(th)}, {json.dumps(conhecidas)}{extra})", timeout=40)
        except Exception:
            return 0
        self._buscado[k] = time.time()
        if not h or not h.get("ok"):
            return 0
        if not th and isinstance(h.get("threads"), dict):
            limite = time.time() - 8 * 86400
            c["threads"] = {r: v for r, v in {**conhecidas, **h["threads"]}.items() if r in abertas or float(r) > limite}
        seg = self.store.data["seguidas"]
        # mensagem já guardada e editada depois no Slack (o prazo corrigido): o texto novo volta para a fila do
        # Claude. A que o Fio não guardou (de antes de acompanhar) fica de fora
        editadas = [m for m in h.get("editadas") or [] if isinstance(m, dict) and m.get("ts")
                    and f"{ch}:{m.get('thread_ts') or m['ts']}" not in seg]
        trocadas = self.store.trocar_editadas(k, self._preparar(editadas)) if editadas else 0
        msgs = h.get("messages") or []
        if not msgs:
            return trocadas
        ate = max(float(m["ts"]) for m in msgs)
        if not th:
            # thread que tem acompanhamento próprio fica só no caderno dela (sem leitura e tarefa repetidas)
            msgs = [m for m in msgs if f"{ch}:{m.get('thread_ts') or m['ts']}" not in seg]
        msgs = self._preparar(msgs)
        novas = self.store.juntar_mensagens(k, msgs) if msgs else []
        self.store.coletou(k, ate, novas)
        return len(novas) + trocadas

    @staticmethod
    def _parou(c: dict) -> bool:
        """FALHAS_MAX falhas seguidas: só pelo clique. A última sendo de rede, tempo esgotado ou Claude
        sobrecarregado, o Fio insiste mais (espera até 2 h entre as tentativas), até FALHAS_MAX_QUEDA."""
        falhas = int(c.get("falhas") or 0)
        return falhas >= FALHAS_MAX and (not c.get("erro_passageiro") or falhas >= FALHAS_MAX_QUEDA)

    def _pode_tentar(self, c: dict, agora: float) -> bool:
        """Depois de falhar: espera 5/10/20 min…; depois de FALHAS_MAX seguidas, só pelo clique."""
        falhas = int(c.get("falhas") or 0)
        if self._parou(c):
            return False
        espera = min(FALHOU * 2 ** max(0, falhas - 1), 7200) * RITMO_ESCALA
        return agora - float(c.get("falhou_em") or 0) >= espera

    def _ritmo(self, c: dict, agora: float) -> dict:
        """Decide se o Claude lê esta conversa agora (ver o topo de docs/caderno-ritmo-lider.md)."""
        pend = set(c.get("pendentes") or [])
        if not pend:
            return {"ler": False, "n": 0}
        msgs = c.get("mensagens") or []
        # mensagem de app (GitHub, CI, alerta) não chama o Claude sozinha: vai junto na próxima leitura. A que
        # marca você conta (e é urgente)
        outros = [m for m in msgs if m["ts"] in pend and not m.get("eu") and (not m.get("bot") or m.get("mencionaMe"))]
        if c.get("notas"):   # aqui quem escreve é você. Arquivo ou link guardado sem comentário não chama o Claude
            outros = [m for m in msgs if m["ts"] in pend and not m.get("bot") and _tem_texto(m.get("text"))]
        if not outros:
            return {"ler": False, "n": 0}
        e = RITMO_ESCALA

        def quando(m):   # a editada depois de lida (ver _coletar) conta da hora da edição, como mensagem nova
            return max(float(m["ts"]), float(m.get("editada") or 0))
        ultimo = max(quando(m) for m in msgs)
        quieto = agora - ultimo
        taxa = sum(1 for m in msgs if float(m["ts"]) > agora - 300 * e) / 5
        primeira = min(quando(m) for m in outros)
        lido = float(c.get("lido_claude_em") or 0)
        ch = c.get("channel") or ""
        urgente = ch.startswith("D") or any(m.get("mencionaMe") for m in outros)
        r = {"n": len(outros), "urgente": urgente, "primeira": primeira}
        falhas = int(c.get("falhas") or 0)
        if self._parou(c):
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

    def _acompanhar(self, ultimas: Optional[dict] = None) -> bool:
        """Passo 2 do ciclo: olha as conversas acompanhadas e chama o Claude só quando o ritmo deixa.
        ultimas: a última mensagem de cada conversa (None: o Slack não respondeu, olha todas)."""
        seg = self.store.data["seguidas"]
        if not seg:
            return False
        mudou = False
        agora = time.time()
        feitos = self.store.data.setdefault("feitos", {})
        for k in list(seg.keys()):
            c = seg.get(k)
            if not c:
                continue
            try:   # uma conversa com dado estragado (state.json editado à mão) não para as outras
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
                ja = k in self.__dict__.setdefault("_coletar_ja", set())   # você respondeu pelo Fio
                self._coletar_ja.discard(k)
                if ja or (not c.get("mensagens") and not c.get("notas")) or mexeu or agora - self._buscado.get(k, 0) >= intervalo * min(1, RITMO_ESCALA * 4):
                    self._latest_visto[k] = latest
                    try:
                        if self._coletar(k, inteira=True) if ja and c.get("mensagens") else self._coletar(k):
                            mudou = True
                    except Exception:
                        pass
                if self._ver_esperando(c):
                    mudou = True
            except Exception as e:
                _log(f"conversa {k}", e)
        auto = self.store.config().get("claude_auto", True)
        agora = time.time()
        pausa = self.store.data.get("claude_pausa") or {}
        pausado = float(pausa.get("ate") or 0) > agora
        if pausa and not pausado:
            self.store.data["claude_pausa"] = None
            mudou = True
        fila = []
        for k, c in list(seg.items()):
            try:
                r = self._ritmo(c, agora)
                # acabou de ser acompanhada (nunca lida): a primeira leitura não espera a conversa acalmar e vai
                # na frente das outras, ainda no limite de leituras por ciclo
                primeira = c.get("caderno") is None and not c.get("analise") and bool(c.get("mensagens")) and not c.get("notas")
                if primeira and self._pode_tentar(c, agora):
                    r = {**r, "n": r["n"] or 1, "ler": True, "primeira": float(c.get("adicionado") or agora)}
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
                    fila.append((-1 if primeira else 0 if r.get("urgente") else 1, r.get("primeira", agora), k))
            except Exception as e:
                _log(f"conversa {k}", e)
        if auto and not pausado and len(fila) < LEITURAS_POR_CICLO:
            # caderno lido com regras antigas: uma releitura, uma vez (a leitura em _ler_ vira "rever")
            na_fila = {k for _, _, k in fila}
            for k, c in list(seg.items()):
                try:
                    cad = c.get("caderno")
                    if (k in na_fila or not cad or int(cad.get("regras") or 1) >= caderno.REGRAS
                            or not c.get("mensagens") or self._marcado(k) or not self._pode_tentar(c, agora)):
                        continue
                    fila.append((2, float(c.get("adicionado") or 0), k))
                except Exception as e:
                    _log(f"conversa {k}", e)
        if fila and not self._lendo_fila:
            self._lendo_fila = True
            self._em_fundo(self._ler_fila, [k for _, _, k in sorted(fila)[:LEITURAS_POR_CICLO]])
        return mudou

    @staticmethod
    def _em_fundo(fn, *args):
        threading.Thread(target=fn, args=args, daemon=True).start()

    def _ler_fila(self, chaves: list):
        """As leituras automáticas, uma de cada vez e fora do ciclo: o Claude leva até 2 min em cada uma, e o resto
        (mensagens novas, marcações, lembretes) não espera por ele."""
        try:
            for k in chaves:
                try:
                    if self._ler(k, "novas"):
                        self.store.save()
                except Exception as e:
                    _log(f"leitura de {k}", e)
        finally:
            self._lendo_fila = False
            self._quer_rapida = True   # a pergunta sua que o Claude acabou de anotar sai da lista da varredura
            self.on_change()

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
        # "a Bia" é a da equipe ou a que fala aqui, mesmo com outra Bia no espaço; com duas por perto, ninguém adivinha
        perto = {p["id"] for p in self.store.equipe()} | {m.get("user") for m in msgs}
        primeiros: dict = {}
        for nome, uid in set(nomes.values()):
            if uid in perto and nome.split():
                primeiros.setdefault(nome.split()[0].lower(), set()).add((nome, uid))
        for primeiro, quem in primeiros.items():
            if len({uid for _, uid in quem}) == 1:
                nomes.setdefault(primeiro, min(quem))
        return nomes

    def _ler(self, k: str, modo: str = "novas", forcar: bool = False) -> Optional[bool]:
        """Uma leitura do Claude. modo: novas (as pendentes) | primeira (monta o caderno) | zero (refaz).
        Uma leitura por conversa de cada vez (o ciclo e o "Ler agora" podem coincidir). Um clique (forcar)
        durante uma leitura fica guardado e roda logo depois dela, na thread que estava lendo: aí devolve None."""
        with self._fila_lock:
            if k in self._lendo:
                if forcar:   # "zero" vale mais que "novas" (refaz tudo)
                    self._depois_ler[k] = "zero" if "zero" in (modo, self._depois_ler.get(k)) else "novas"
                    return None
                return False
            self._lendo.add(k)
        try:
            leu = self._ler_(k, modo, forcar)
            while True:
                with self._fila_lock:
                    depois = self._depois_ler.pop(k, None)
                    if not depois:
                        self._lendo.discard(k)   # junto com a conferência: nenhum clique fica sem leitura
                        return leu
                leu = self._ler_(k, depois, True) or leu
        except BaseException:
            with self._fila_lock:
                self._lendo.discard(k)
                self._depois_ler.pop(k, None)
            if self.ocupado.get(k) == "lendo":   # o clique que esperava não fica com "lendo" para sempre
                self._marcar(k, None)
            raise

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
        alem: set = set()   # mensagens de app que ficam de fora desta leitura e saem da fila como lidas
        if modo in ("primeira", "zero", "rever"):
            novas, contexto = msgs[-caderno.PRIMEIRA:], []
        else:
            novas = [m for m in msgs if m["ts"] in pend]
            # alerta e CI não chamam o Claude sozinhos e se acumulam num canal onde quase só app escreve: vão só os
            # últimos (o que marca você vai sempre), e a leitura não vira um lote de centenas
            app = [m for m in novas if m.get("bot") and not m.get("mencionaMe")]
            alem = {m["ts"] for m in app[:-APP_POR_LEITURA]}
            novas = [m for m in novas if m["ts"] not in alem]
            if not novas:
                c["analise_pendente"] = False
                return False
            ini = float(novas[0]["ts"])
            contexto = [m for m in msgs if m["ts"] not in pend and float(m["ts"]) < ini][-caderno.CONTEXTO:]
        if not novas:
            return False
        ctx_txt, novas_txt, mapa = caderno.numerar(contexto, novas)
        lidas_antes = {m["ts"] for m in contexto} | ({m["ts"] for m in novas if m["ts"] not in pend} if modo in ("zero", "rever") else set())
        cfg = self.store.config()
        equipe = [p["nome"] for p in self.store.equipe()] if cfg.get("modo_lider") else []
        texto = caderno.texto(cad, k, feitos, me_nome, zero=(modo == "zero"), sem_assunto=(modo == "rever"))
        resumo = (c.get("analise") or {}).get("resumo")
        if modo == "novas" and isinstance(resumo, str) and resumo.strip():
            texto += "\nResumo da última leitura (as tarefas acima prevalecem): " + " ".join(resumo.split())[:1000]
        opcoes = {}
        if cfg["cruzar_tarefas"] and not c.get("notas"):
            with self.store._lock:
                # O ciclo pode atualizar o destino de um link enquanto o agente lê o pedido.
                mapa = {n: m.copy() for n, m in mapa.items()}
                opcoes = entregas.candidatas(self.store.data["seguidas"], k, feitos, mapa, len(contexto))
        externas = "\n".join(f"{ref} · {op.linha}" for ref, op in opcoes.items())
        if not self._marcado(k):
            self._marcar(k, "lendo")
        try:
            if c.get("notas"):
                delta = claude.ler_notas(me_nome, texto, ctx_txt, novas_txt, self._projetos_das_notas(c))
            else:
                passada = assumidas.para_o_claude(c["passada"], me_nome, caderno._data(c["passada"]["ts"])) if c.get("passada") else ""
                delta = claude.ler_conversa(me_nome, self._rotulo(c), texto, ctx_txt, novas_txt, equipe,
                                            primeira=(modo != "novas"), passada=passada, externas=externas)
        finally:
            if self.ocupado.get(k) == "lendo":
                self._marcar(k, None)
        agora = time.time()
        if self.store.data["seguidas"].get(k) is not c or cfg["agente"] != self.store.config()["agente"]:
            return False   # a leitura terminou depois de parar de acompanhar ou trocar o agente
        if not isinstance(delta, dict) or delta.get("_erro"):
            erro = (delta or {}).get("_erro", "sem resposta") if isinstance(delta, dict) else "resposta estranha"
            self._falhou(c, k, str(erro), agora)
            return True
        try:
            # A pessoa pode ter concluído uma tarefa durante a leitura.
            with self.store._lock:
                if opcoes:
                    atuais = {m["ts"]: m for m in c.get("mensagens") or []}
                    if any(m["ts"] in atuais and atuais[m["ts"]] != m for m in mapa.values()):
                        return False  # houve uma edição. A fila preserva a mensagem para a próxima leitura.
                res = caderno.aplicar(cad, delta, mapa, k, self.store.data["feitos"], me_id, me_nome, self._nomes(msgs), agora,
                                      zero=(modo == "zero"), relendo=(modo in ("zero", "rever")), lidas=lidas_antes,
                                      andamento=self.store.data.get("andamento"))
                c["caderno"] = cad
                if opcoes and self.store.config()["cruzar_tarefas"]:
                    outras = entregas.aplicar(self.store.data["seguidas"], k, self.store.data["feitos"], mapa, opcoes,
                                              delta.get("entregas_externas"), agora)
                    for destino, mudancas in outras.items():
                        self._recalcular_visao(destino)
                        self._avisar_conclusoes(destino, self.store.data["seguidas"][destino].get("name", destino), mudancas)
            if res["itens_novos"]:
                self.store.tarefa_voltou(k, [t for t, _ in res["itens_novos"]])
            self.store.promessa_no_caderno(k, res["novas"])
            base = {x: delta.get(x) for x in ("titulo", "resumo", "me_envolve", "pendente_resposta", "pergunta",
                                              "prioridade")}
            n = delta.get("pergunta_msg")   # de onde saiu o pedido: junta com a tarefa da mesma mensagem
            base["pergunta"] = caderno.sem_numero(base["pergunta"], n)
            base["pergunta_ts"] = (mapa.get(n) or {}).get("ts") if base["pergunta"] else None
            ultima = novas[-1]
            base.update({"permalink": ultima.get("permalink"), "ultima_msg": (ultima.get("text") or "")[:160],
                         "ultima_de": ultima.get("userName")})
            analise = caderno.visao(cad, k, me_id, base)
        except Exception as e:
            # resposta fora do formato: conta como falha (senão a conversa seria lida de novo a cada ciclo)
            self._falhou(c, k, f"resposta que o Fio não entendeu ({type(e).__name__})", agora)
            return True
        lidas = {m["ts"] for m in novas} | alem
        lido_ate = max(float(m["ts"]) for m in novas)
        # tira da fila só o que o Claude leu (o que chegou enquanto ele pensava fica para a próxima)
        with self.store._lock:   # o ciclo segue durante a leitura e pode estar pondo mensagens nesta lista
            c["pendentes"] = [t for t in (c.get("pendentes") or [])
                              if t not in lidas and (modo == "novas" or float(t) > lido_ate)]
        c["lido_claude_em"], c["analise_pendente"], c["ritmo"], c["falhou_em"], c["falhas"] = agora, False, None, 0, 0
        self._ver_esperando(c)   # o que ele leu passa a valer pelo que ele disse
        c["erro_passageiro"] = False
        # o Claude respondeu: a queda passou. As conversas que esperavam por ela voltam ao ritmo normal já. O tempo
        # esgotado fica: pode ser só daquela conversa (texto grande), e cada tentativa ocupa a fila por 2 min
        for o in self.store.data["seguidas"].values():
            if o.get("erro_passageiro") and o.get("erro_passageiro") != "tempo":
                o["falhou_em"], o["falhas"], o["erro_passageiro"] = 0, 0, False
        if (self.store.data.get("claude_pausa") or {}).get("conta"):
            self.store.data["claude_pausa"] = None   # entrou no Claude: a leitura automática volta
        self._avisou_conta = False
        if res.get("paradas"):
            p = res["paradas"]
            self.store.evento(T("1 tarefa parada há mais de 30 dias saiu de {nome}", nome=c.get("name", k)) if p == 1 else
                              T("{n} tarefas paradas há mais de 30 dias saíram de {nome}", n=p, nome=c.get("name", k)), k)
        self.store.atualizar_conversa(k, lido_ate, analise, len(novas))
        nome = c.get("name", k)
        if modo == "primeira":
            self.store.evento(T("O Claude leu {nome}", nome=nome), k)
        elif modo == "rever":
            n = len(res["novas"])
            self.store.evento(T("O Claude releu {nome} com as regras novas", nome=nome) + ": "
                              + (T("{n} tarefas que faltavam", n=n) if n > 1 else T("1 tarefa que faltava") if n
                                 else T("nenhuma tarefa faltando")), k)
        elif modo == "zero":
            self.store.evento(T("O Claude releu {nome} do zero", nome=nome), k)
        else:
            de_outros = sum(1 for m in novas if c.get("notas") or not m.get("eu"))
            if de_outros:
                self.store.evento(T("O Claude leu 1 mensagem nova em {nome}", nome=nome) if de_outros == 1 else
                                  T("O Claude leu {n} mensagens novas em {nome}", n=de_outros, nome=nome), k)
            self._avisar_tarefas_novas(k, c, res["novas"])
        self._avisar_itens_novos(k, c, res["itens_novos"])
        # em toda leitura (também na releitura das regras novas e no Reler do zero): o que foi fechado aparece na
        # Atividade, para você conferir e desfazer
        self._avisar_conclusoes(k, nome, res)
        self.store.limpar_feitos()   # o Claude já não vê o pedido: o "Já resolvi" dele não vale para o próximo
        self.store.save()
        return True

    def _avisar_conclusoes(self, k, nome, res):
        for t in res["concluidas"]:
            self.store.evento(T("Concluída em {nome}: {tarefa}", nome=nome, tarefa=t["texto"][:70]), k)
        for t, i in res["itens_feitos"]:
            self.store.evento(T("Item feito em {tarefa}: {item}", tarefa=t["texto"][:60], item=i["texto"][:60]), k)

    def _chaves_antigas(self) -> list:
        """Onde mais a chave antiga de uma tarefa aparece (adiar e lembretes já dados)."""
        d = self.store.data
        av, ad = d.setdefault("avisados", {}), d.setdefault("adiados", {})
        return [(ad, ""), (av, "prom:"), (av, "adiado:")]

    def _falhou(self, c: dict, k: str, erro: str, agora: float):
        """O Claude não leu: espera cada vez mais; depois de FALHAS_MAX seguidas, só pelo clique."""
        nome = c.get("name", k)
        _log(f"o Claude não leu {nome}", RuntimeError(erro))   # o texto técnico fica só no fio.log
        ate = claude.limite_ate(erro)
        if ate:
            # limite do plano: para de tentar sozinho até voltar (clique em "Ler agora" ainda tenta)
            self.store.data["claude_pausa"] = {"ate": ate, "t": agora}
            self.store.evento(T("O Claude chegou no limite do plano; o Fio volta a ler sozinho {quando}",
                                quando=claude.quando_volta(ate)), k)
        elif claude.sem_conta(erro):
            # sem login no Claude (ou ele não está instalado): não é falha da conversa. A leitura automática para e
            # tenta de novo a cada 10 min; Conexões vendo o login (ou um "Ler agora" que dá certo) volta na hora.
            # A conversa não marca falha: com a pausa tirada, ela é lida já, sem esperar os 5 min de uma falha
            instalar = erro in (claude.SEM_CLAUDE, "agente:ausente")
            self.store.data["claude_pausa"] = {"ate": agora + SEM_CONTA * RITMO_ESCALA, "t": agora, "conta": True,
                                               "instalar": instalar, **({"erro": erro} if erro in agentes.SEM_CONTA else {})}
            if not getattr(self, "_avisou_conta", False):
                self._avisou_conta = True
                self.store.evento(claude.explicar(erro) if erro in agentes.SEM_CONTA else
                                  T("Instale o Claude Code para o Fio ler as conversas") if instalar
                                  else T("Entre na sua conta do Claude para o Fio voltar a ler as conversas"), k)
        else:
            c["falhou_em"] = agora
            c["falhas"] = int(c.get("falhas") or 0) + 1
            # o tempo esgotado à parte: a leitura boa de outra conversa não o zera (ver _ler_)
            c["erro_passageiro"] = (("tempo" if erro == claude.TEMPO_ESGOTADO else "rede")
                                    if claude.passageiro(erro) else False)
            if self._parou(c):
                c["analise_pendente"] = True
                self.store.evento(T("O Claude não conseguiu ler {nome}; o Fio parou de tentar sozinho. "
                                    "Clique em Ler agora para tentar de novo.", nome=nome), k)
            elif c["falhas"] == 1:   # uma vez por série: a Atividade não se enche do mesmo aviso
                self.store.evento(T("O Claude não conseguiu ler {nome}; o Fio tenta de novo sozinho", nome=nome), k)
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
                T("pedido por {nome}", nome=t["para"]) if t.get("para") else "",
                nome,
                T("prazo {quando}", quando=_quando(t["prazo"])) if t.get("prazo") else "",
            ) if x)
            self._notificar(T("Nova tarefa: {tarefa}", tarefa=t.get("texto", "")[:90]), detalhe, "tarefa", abrir=k)
        else:
            self._notificar(T("{n} tarefas novas em {nome}", n=len(novas), nome=nome),
                            " · ".join(t.get("texto", "")[:50] for t in novas[:3]), "tarefa", abrir=k)
        self.store.evento(T("Tarefa nova em {nome}: {tarefa}", nome=nome, tarefa=novas[0].get("texto", "")[:80]), k)

    def _avisar_itens_novos(self, k: str, c: dict, novos: list[tuple]):
        """O trabalho que você já tinha ganhou uma parte. O aviso é só do que outra pessoa pediu."""
        for t, i in novos:
            self.store.evento(T("Item novo em {tarefa}: {item}", tarefa=t["texto"][:60], item=i["texto"][:60]), k)
        eu = self._me.get("userId")
        dos_outros = [(t, i) for t, i in novos if i.get("origem") and i["origem"].get("uid") != eu]
        if not dos_outros:
            return
        t, i = dos_outros[0]
        texto = i["texto"][:90] if len(dos_outros) == 1 else " · ".join(i["texto"][:50] for _, i in dos_outros[:3])
        self._notificar(T("Item novo em {tarefa}", tarefa=t["texto"][:70]) if len({t["id"] for t, _ in dos_outros}) == 1
                        else T("{n} itens novos em {nome}", n=len(dos_outros), nome=c.get("name", k)), texto, "tarefa", abrir=k)

    # ---- modo líder ---------------------------------------------------------
    def pedir_equipe(self, uid: Optional[str] = None):
        if uid:
            self._equipe_so.add(uid)
        self._quer_equipe = True
        self.acordar()

    def ver_pessoa(self, uid: str):
        """Você abriu a página de alguém da equipe: o que ela acabou de prometer não espera a rodada de 5 min."""
        d = (self.store.data.get("equipe_dados") or {}).get(uid) or {}
        if self.store.config().get("modo_lider") and time.time() - max(float(d.get("atualizado") or 0), self._equipe_tentou.get(uid, 0)) > 60:
            self.pedir_equipe(uid)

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
                try:   # uma mensagem que a varredura não entende não para a rodada das outras pessoas
                    textos = t.get("mensagens", [])
                    for m in textos:
                        m["raw"] = m.get("text", "")
                    textos = self._preparar(textos)
                    for m in textos:
                        m["eu"] = m.get("user") == uid
                    mencoes = [m for m in self._preparar(mn.get("matches", [])) if m.get("user") != uid]
                    v = pendencias.Varredura(uid, self._ler_como(uid), caches.setdefault(uid, {}), orcamento=4,
                                             vistos=pendencias.vistos(self.store.data.get("feitos") or {}, f"eq:{uid}:")) \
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
                except Exception as e:
                    _log("equipe", e)
                    continue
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
                self.store.save()
                self.on_change()
            return mudou
        except Exception as e:
            _log("equipe", e)
            return False
        finally:
            self._equipe_rodando = False

    def separar_projetos(self, pedidos):
        """Pendências aberta "Por projeto": o Claude diz de que projeto é o que ainda não tem resposta. Uma chamada por vez,
        só com o que é novo; com a leitura automática desligada, fica o nome da conversa."""
        chave, agora = "projetos", time.time()
        itens = porprojeto.faltam(pedidos, self.store.data["projeto_de"])
        pausado = float((self.store.data.get("claude_pausa") or {}).get("ate") or 0) > agora
        if not itens or pausado or not self.store.config().get("claude_auto", True) or agora - self._projetos_falhou < FALHOU * RITMO_ESCALA:
            return
        with self._fila_lock:
            if chave in self.ocupado:
                return
            self.ocupado[chave] = "separando"
        self.on_change()
        try:
            das_notas = [t.get("projeto") for c in self.store.data["seguidas"].values() if c.get("notas")
                         for t in (c.get("caderno") or {}).get("tarefas") or []]
            r = claude.separar_projetos(self._nome(), porprojeto.linhas(itens), porprojeto.conhecidos(self.store.data["projeto_de"], das_notas))
            novos = porprojeto.respostas(itens, r.get("itens"))
            if novos:
                self.store.guardar_projetos(novos)
                return
            self._projetos_falhou = time.time()
            ate = claude.limite_ate(str(r.get("_erro") or ""))
            if ate:
                self.store.data["claude_pausa"] = {"ate": ate, "t": time.time()}
                self.store.save()
        except Exception as e:
            self._projetos_falhou = time.time()
            _log("separar por projeto", e)
        finally:
            self._marcar(chave, None)

    def contexto_oferta(self, key: str):
        """Você abriu um cartão de "Parece que você assumiu": o Claude lê a conversa uma vez e conta do que se trata."""
        x = next((x for x in (self.store.data.get("pendencias") or {}).get("assumidas") or [] if x["key"] == key), None)
        chave = "of:" + key
        if not x or (self.store.data["contextos"].get(key) or {}).get("resumo"):
            return
        with self._fila_lock:
            if chave in self.ocupado:
                return
            self.ocupado[chave] = "resumindo"
        self.on_change()
        try:
            erro = T("Não consegui ler as mensagens no Slack agora. Tente de novo daqui a pouco.")
            msgs = self._ler_como(self._me.get("userId"))(x["channel"], x.get("root"), None if x.get("root") else f"{float(x['ts']) - 6 * 3600:.6f}", 60)
            if msgs:
                # a primeira diz do que a thread trata; o resto que interessa está no fim
                msgs = msgs if len(msgs) <= 40 else [msgs[0], *msgs[-39:]]
                r = claude.contexto_oferta(self._nome(), x.get("label") or "?", assumidas.para_o_claude(x, self._nome(), claude.quando_msg(x["ts"])),
                                           claude._linhas([{**m, "text": segredos.esconder(str(m.get("text") or ""))[:1200]} for m in msgs]))
                if r.get("resumo"):
                    contexto = {"titulo": r.get("titulo") or "", "resumo": r["resumo"], "itens": r.get("itens") or [], "prazo": r.get("prazo"),
                                "incerto": partes.incerto(r.get("incerto")), "t": time.time()}
                    self.store.guardar_contexto(key, contexto)
                    self.store.completar_tarefa(key, contexto)
                    return
                erro = claude.explicar(str(r.get("_erro") or ""))
                ate = claude.limite_ate(str(r.get("_erro") or ""))
                if ate:
                    self.store.data["claude_pausa"] = {"ate": ate, "t": time.time()}
            self.store.guardar_contexto(key, {"erro": erro, "erro_t": time.time()})
        except Exception as e:
            _log("contexto de uma oferta", e)
        finally:
            self._marcar(chave, None)
            self.on_change()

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
            d = self.store.data.setdefault("equipe_dados", {}).setdefault(uid, {})
            antes = {k: v for k, v in (d.get("resumo") or {}).items() if k in ("texto", "t") and (d.get("resumo") or {}).get("texto")}
            if not t.get("ok"):   # sem as mensagens, o Claude resumiria só a lista de pendências: não gasta com isso
                d["resumo"] = {**antes, "erro": T("Não consegui ler as mensagens no Slack agora. Tente de novo daqui a pouco."),
                               "erro_t": time.time()}
                self.store.save()
                return
            msgs = self._preparar(t.get("mensagens", []))
            limite = time.time() - 7 * 86400
            feitos = self.store.data.get("feitos") or {}
            msgs = sorted((m for m in msgs if float(m["ts"]) > limite), key=lambda m: float(m["ts"]))[-80:]
            linhas = [f"[{time.strftime('%d/%m %H:%M', time.localtime(float(m['ts'])))}] {m.get('label') or '?'}: "
                      f"{segredos.esconder(m.get('text') or '')[:400]}" for m in msgs]   # antes do corte: meia chave não parece chave
            entregas = []
            for k, c in self.store.data["seguidas"].items():
                for x in ((c.get("caderno") or {}).get("tarefas") or []):
                    if x.get("dono_id") == uid:
                        # o que você marcou vale como entregue, e a entrega de antes da semana não é notícia
                        feita = caderno.feita(k, x, feitos)
                        quando = max(float((x.get("prova") or {}).get("ts") or x.get("feita_em") or 0),
                                     *(float(feitos.get(ch) or 0) for ch in (caderno.chave_tarefa(k, x), caderno.chave_aguardo(k, x))))
                        if feita and quando < limite:
                            continue
                        estado = "feita" if feita else "aberta"
                        entregas.append(f"- {x['texto']} ({c.get('name', k)}; {estado}"
                                        + (f"; prazo {x['prazo']}" if x.get("prazo") else "") + ")")
            dados = (self.store.data.get("equipe_dados") or {}).get(uid) or {}
            aberto = lambda e: f"eq:{uid}:{e.get('key')}:{e.get('ultima_ts') or e.get('ts')}" not in feitos
            for pr in dados.get("promessas") or []:
                entregas.append(f"- prometeu: {pr.get('texto')} (prazo {pr.get('prazo')}, {pr.get('label') or ''}"
                                + ("; entregue" if pr.get("key") in feitos else "") + ")")
            for e in filter(aberto, dados.get("esperam") or []):
                entregas.append(f"- {e.get('de') or 'alguém'} espera resposta dela em {e.get('label') or '?'}: "
                                f"{(e.get('texto') or '')[:160]}")
            for e in filter(aberto, dados.get("espera") or []):
                entregas.append(f"- ela espera resposta de {e.get('quem') or 'alguém'} em {e.get('label') or '?'}: "
                                f"{(e.get('texto') or '')[:160]}")
            r = claude.resumo_pessoa(self._nome(), p["nome"], "\n".join(linhas), "\n".join(entregas))
            if not any(x["id"] == uid for x in self.store.equipe()):
                return   # saiu da equipe enquanto o Claude escrevia
            d = self.store.data.setdefault("equipe_dados", {}).setdefault(uid, {})
            agora = time.time()
            d["resumo"] = ({"texto": r["texto"], "t": agora} if r.get("texto") else
                           {**antes, "erro": r.get("_erro") or T("O Claude não respondeu."), "erro_t": agora})
            self.store.save()
        finally:
            self._marcar(chave, None)
            self.on_change()

    def _itens_da_pessoa(self, uid: str) -> list[dict]:
        """O que está aberto na página dela, com a chave que a janela usa: {key, tipo, texto, channel, thread_ts, ts, prazo}."""
        feitos = self.store.data.get("feitos") or {}
        dados = (self.store.data.get("equipe_dados") or {}).get(uid) or {}
        out = []
        for k, c in self.store.data["seguidas"].items():
            for t in ((c.get("caderno") or {}).get("tarefas") or []):
                if t.get("dono_id") == uid and not caderno.feita(k, t, feitos):
                    o = t.get("origem") or {}
                    out.append({"key": (caderno.chave_aguardo if t.get("tipo") == "pedi" else caderno.chave_tarefa)(k, t), "tipo": "tarefa",
                                "texto": t["texto"], "channel": c.get("channel") or k.split(":")[0], "ts": o.get("ts"),
                                "thread_ts": c.get("thread_ts") or o.get("thread_ts"), "label": c.get("name"), "prazo": t.get("prazo")})
        for p in dados.get("promessas") or []:
            if p.get("key") not in feitos:
                out.append({**p, "tipo": "prometeu", "texto": p.get("mensagem") or p.get("texto")})
        for tipo, lista in (("esperam", dados.get("esperam")), ("espera", dados.get("espera"))):
            for x in lista or []:
                ts = x.get("ultima_ts") or x.get("ts")
                chave = f"eq:{uid}:{x.get('key')}:{ts or ''}"
                if chave not in feitos:
                    out.append({"key": chave, "tipo": tipo, "texto": x.get("texto"), "channel": x.get("channel"), "ts": ts,
                                "thread_ts": x.get("thread_ts"), "label": x.get("label"), "quem": x.get("de") or x.get("quem")})
        return [i for i in out if i.get("key") and i.get("channel")]

    def entender_pessoa(self, uid: str, clique: bool = False):
        """Você abriu a página de alguém da equipe: o Claude lê uma vez o que ainda está em frase crua e junta por
        assunto. Sem novidade não chama; com a leitura automática desligada, só no clique."""
        p = next((x for x in self.store.equipe() if x["id"] == uid), None)
        chave, agora = "pe:" + uid, time.time()
        d = (self.store.data.get("equipe_dados") or {}).get(uid) or {}
        antes = d.get("entendido") or {}
        itens = self._itens_da_pessoa(uid)[:ENTENDER_ITENS]
        lidos = set(antes.get("lidos") or [])
        novos = [i for i in itens if i["key"] not in lidos and i["tipo"] != "tarefa"]   # a tarefa do caderno já é do Claude
        pausado = float((self.store.data.get("claude_pausa") or {}).get("ate") or 0) > agora
        if not p or not novos or (not clique and (pausado or not self.store.config().get("claude_auto", True)
                                                  or agora - float(antes.get("erro_t") or 0) < FALHOU * RITMO_ESCALA)):
            return
        with self._fila_lock:
            if chave in self.ocupado:
                return
            self.ocupado[chave] = "entendendo"
        self.on_change()
        try:
            ler, conversas, onde = self._ler_como(uid), [], {}
            for i in itens:
                onde.setdefault((i["channel"], i.get("thread_ts")), []).append(i)
            for (ch, th), seus in list(onde.items())[:ENTENDER_CONVERSAS]:
                tempos = [float(i["ts"]) for i in seus if i.get("ts")]
                msgs = ler(ch, th, None if th or not tempos else f"{min(tempos) - 6 * 3600:.6f}", 40)
                if msgs:
                    conversas.append(f"## {seus[0].get('label') or '?'}{' (thread)' if th else ''}\n"
                                     + claude._linhas([{**m, "text": segredos.esconder(str(m.get("text") or ""))[:600]} for m in msgs[-30:]]))
            if not conversas:   # sem o Slack, o Claude só repetiria a frase crua: não gasta com isso
                self.store.data.setdefault("equipe_dados", {}).setdefault(uid, {})["entendido"] = {
                    **antes, "erro": T("Não consegui ler as mensagens no Slack agora. Tente de novo daqui a pouco."), "erro_t": time.time()}
                return
            nomes = {"prometeu": "disse que faria", "tarefa": "tarefa já anotada", "esperam": "alguém espera resposta", "espera": "espera resposta de alguém"}
            linhas = [f"I{n} · {nomes[i['tipo']]}{' (' + i['quem'] + ')' if i.get('quem') else ''} · {i.get('label') or '?'}"
                      f" · {claude.quando_msg(i.get('ts'))}{' · prazo da regra: ' + i['prazo'] if i.get('prazo') else ''}: "
                      + str(i.get("texto") or "")[:500].replace("\n", " ⏎ ") for n, i in enumerate(itens, 1)]
            r = claude.entender_pessoa(self._nome(), p["nome"], "\n".join(linhas), "\n\n".join(conversas))
            if not any(x["id"] == uid for x in self.store.equipe()):
                return   # saiu da equipe enquanto o Claude lia
            d = self.store.data.setdefault("equipe_dados", {}).setdefault(uid, {})
            if isinstance(r.get("assuntos"), list):
                d["entendido"] = {"assuntos": pendencias.assuntos_da_pessoa(r["assuntos"], itens), "lidos": [i["key"] for i in itens], "t": time.time()}
            else:
                erro = str(r.get("_erro") or "")
                ate = claude.limite_ate(erro)
                if ate:
                    self.store.data["claude_pausa"] = {"ate": ate, "t": time.time()}
                d["entendido"] = {**antes, "erro": claude.explicar(erro), "erro_t": time.time()}
            self.store.save()
        except Exception as e:
            _log("entender a pessoa", e)
        finally:
            self._marcar(chave, None)

    def _marcado(self, k: str) -> bool:
        return k in self.ocupado

    def _atualizar_mencoes(self) -> bool:
        try:
            r = self._call("window.__FIO.mentions(0, 100)", timeout=60)
        except Exception:
            return False
        if not r or not r.get("ok"):
            return False
        antigos = {m["ts"] for m in self.store.data["mencoes"]}
        matches = self._preparar(r.get("matches", []))
        if len(matches) >= 100:
            # página cheia: as menções da semana que ficaram de fora continuam (um pedido antigo sem resposta
            # não some de Responder só porque marcaram você muitas vezes depois)
            corte, limite = min(float(m["ts"]) for m in matches), time.time() - pendencias.SETE_DIAS
            vistas = {(m.get("channel"), m["ts"]) for m in matches}
            matches += [m for m in self.store.data["mencoes"] if limite < float(m["ts"]) < corte
                        and (m.get("channel"), m["ts"]) not in vistas]
        primeira_vez = not self.store.data["mencoes"]
        mudou = self.store.set_mencoes(matches)
        chegaram = [m for m in matches if m["ts"] not in antigos and float(m["ts"]) > time.time() - 3600]
        if chegaram:
            self._procurar_mencao, self._quer_rapida = 0, True
        for k in {self._seguida_de(m) for m in chegaram} - {None}:
            # marcaram você numa conversa acompanhada e a mensagem ainda não veio (resposta em thread não mexe na
            # última mensagem do canal): busca já
            c = self.store.data["seguidas"].get(k) or {}
            tem = {m["ts"] for m in c.get("mensagens") or []}
            if c.get("mensagens") and any(m["ts"] not in tem for m in chegaram if self._seguida_de(m) == k):
                self._coletar(k, inteira=True)
                mudou = self._ver_esperando(c) or mudou
        # avisa só das novas de verdade: nada na primeira leitura (seriam as
        # antigas), nada com mais de 1 h, nada de conversa já acompanhada
        novos = [m for m in chegaram if not self.store.seguindo(m.get("channel", ""), m.get("thread_ts"))]
        for m in ([] if primeira_vez else novos[:3]):
            # sem aviso na área de trabalho: o próprio Slack já avisa das menções
            self.store.evento(T("{nome} marcou você em {onde}", nome=m.get("userName", "?"), onde=m.get("channelName", "?")))
            mudou = True
        return mudou

    def _seguida_de(self, m: dict) -> Optional[str]:
        """A chave da conversa acompanhada de que esta mensagem faz parte (a thread primeiro), ou None."""
        seg, ch = self.store.data["seguidas"], m.get("channel") or ""
        th = f"{ch}:{m.get('thread_ts') or m.get('ts')}"
        return th if th in seg else ch if ch in seg else None

    def _atualizar_pendencias(self, rapida: bool = False) -> bool:
        """rapida: com as suas mensagens da última varredura completa (até 2 min atrás), sem outra busca."""
        me = self._me.get("userId")
        if not me:
            return False
        minhas = self._minhas if rapida else None
        if minhas is None:
            try:
                r = self._call("window.__FIO.meusTextos(1)", timeout=60) or {}
            except Exception:
                return False
            if not r.get("ok"):
                return False
            minhas = r.get("mensagens", [])
            for m in minhas:
                m["raw"] = m.get("text", "")
            self._minhas = minhas = self._preparar(minhas)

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
        # você respondeu ou reagiu pelo Fio: o que estava guardado daquela conversa ainda diz que esperam você
        mudadas = self.__dict__.setdefault("_pend_mudadas", [])
        while mudadas:
            e = mudadas.pop(0)
            ch, root = e.get("ch"), e.get("root")
            # fica como vencido em vez de sair: relê quando sobrar leitura nesta varredura; sem leitura, mostra
            # o que já sabia (o pedido não some da lista sem a varredura confirmar a resposta)
            for ck in [f"dm:{ch}"] + ([f"th:{ch}:{root}", f"q:{ch}:{root}"] if root else []):
                if isinstance(cache.get(ck), dict):
                    cache[ck] = {**cache[ck], "checked": time.time() - 1800}
            if root and e.get("L"):   # resposta fora da thread a uma menção solta: a busca demora a achar a sua mensagem
                cache[f"th:{ch}:{root}"] = {"L": e["L"], "respondida": True, "checked": time.time()}
        # cache vazio (primeira vez): lê mais de uma vez só; depois, no máximo 8 leituras a cada ~2 min
        v = pendencias.Varredura(me, ler, cache, orcamento=25 if len(cache) < 5 else 15 if self.volta else 8,
                                 vistos=pendencias.vistos(self.store.data.get("feitos") or {}))
        p = v.rodar(self.store.data.get("recentes") or [], self.store.data.get("mencoes") or [], minhas,
                    set(self.store.data["seguidas"].keys()))
        grupos = {r["id"] for r in self.store.data.get("recentes") or [] if r.get("tipo") == "grupo"}
        p["outros"] = sorted(p["outros"] + pendencias.perguntas_seguidas(self.store.data["seguidas"], grupos),
                             key=lambda x: float(x["ts"]))
        p["promessas"] = pendencias.juntar_promessas(
            (self.store.data.get("pendencias") or {}).get("promessas") or [], p["promessas"], relidas=minhas,
            manter=pendencias.promessas_adiadas(self.store.data))
        p["assumidas"], prontas = assumidas.procurar(
            v, self.store.data.get("recentes") or [], minhas, set(self.store.data["seguidas"]), self.store.data.get("feitos") or {},
            p["promessas"], self._nome_do_canal, self.store.data.get("historico") or {})
        self._faltou = v.faltou
        novas = {x["key"] for x in p["voce"]}
        limite = time.time() - pendencias.SETE_DIAS + 600
        seg = self.store.data["seguidas"]

        def viu_resposta(x: dict) -> bool:
            # a varredura viu a sua resposta ou reação (sumir da lista não basta: a busca só traz as últimas)
            ch = x.get("channel")
            if x.get("tipo") == "mencao":
                return bool((cache.get(f"th:{ch}:{x.get('root')}") or {}).get("respondida"))
            c = cache.get(f"dm:{ch}") or {}
            return bool(c.get("eu_ultimo") or c.get("reagi")
                        or any(d.get("reagi") or d.get("respondi") for d in c.get("depois") or []))

        # saiu da lista porque você respondeu (e não porque passou a acompanhar ou ficou velho demais)
        respondidas = [{"key": k, "titulo": self._titulo_item(x), "ts": x.get("ultima_ts")} for k, x in antes.items()
                       if k not in novas and float(x.get("ultima_ts") or 0) > limite and viu_resposta(x)
                       and x.get("channel") not in seg and f"{x.get('channel')}:{x.get('root')}" not in seg]
        def minha_resposta(x: dict) -> Optional[dict]:
            c = cache.get(f"th:{x.get('channel')}:{x.get('root')}" if x.get("tipo") == "mencao" else f"dm:{x.get('channel')}") or {}
            return next((m for m in reversed([*(c.get("contexto") or []), *([c["minha"]] if c.get("minha") else [])])
                         if m.get("eu") and float(m["ts"]) > float(x.get("ultima_ts") or 0)), None)

        # o histórico guarda o que você entregou e os pedidos que respondeu ("bom dia" não é pedido)
        guardar = [historico.da_oferta(x) for x in prontas] + [
            historico.da_resposta(x, minha_resposta(x)) for x in (antes[r["key"]] for r in respondidas)
            if x.get("tipo") == "mencao" or assumidas.pede_algo(x.get("texto"))] + historico.marcadas(p["voce"], self.store.data.get("feitos") or {})
        return bool(self.store.guardar_historico(guardar)) | self.store.set_pendencias(p, respondidas)

    def _nome_do_canal(self, ch: str) -> Optional[str]:
        try:
            return self._call(f"window.__FIO.channelName({json.dumps(ch)})")
        except Exception:
            return None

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
            if analise.get("pendente_resposta") or c.get("esperando"):
                # a chave é a conversa (o texto do Claude muda a cada leitura); a versão é o ts de quem pediu
                chave = f"pend:{k}"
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
            ak = "prom:" + pr["key"] + ":" + prazo  # o horário corrigido (por você ou pelo Claude) merece um novo aviso
            # Um aviso de prazo desativado não deve silenciar a volta do item adiado.
            if 0 < fim - agora <= 1800 and ak not in av and self.store.config()["avisar_promessa"]:
                av[ak] = agora
                avisadas.add(pr["key"])
                mudou = True
                self._notificar((T("Você prometeu para as {hora}", hora=_hhmm(prazo)) if pr.get("tipo", "prometi") == "prometi"
                                 else T("Prazo às {hora}", hora=_hhmm(prazo))),
                                f"{pr.get('texto', '')[:110]}" + (f" · {pr['label']}" if pr.get("label") else ""), "promessa",
                                abrir=pr.get("abrir") or (f"{pr['channel']}:{pr['thread_ts']}" if pr.get("thread_ts")
                                                          else pr.get("channel")))
        voltaram = []
        for key, a in list(adiados.items()):
            if so_pessoais and not key.startswith("local:"):
                continue
            if (key in feitos or (key.startswith(("pend:", "tar:", "local:", "pr:")) and key not in ativas)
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
            voltou = T("Voltou: {titulo}", titulo=a.get("titulo") or T("um item adiado"))
            self._notificar(voltou, T("Você tinha adiado até {hora}", hora=time.strftime("%H:%M", time.localtime(a["ate"]))),
                            "adiado")
            self.store.evento(voltou)
        elif voltaram:
            self._notificar(T("Voltaram {n} itens que você adiou", n=len(voltaram)),
                            " · ".join((a.get("titulo") or "?")[:40] for a in voltaram[:4]), "adiado")
            self.store.evento(T("Voltaram {n} itens adiados", n=len(voltaram)))
        for k in [k for k, t in av.items() if agora - t > 3 * 86400]:
            av.pop(k, None)
        return mudou

    def _atualizar_recentes(self) -> bool:
        # as seções antes: as conversas delas e as favoritas vêm na lista mesmo paradas (fora das 400 mais recentes)
        secoes = False
        try:
            s = self._call("window.__FIO.secoes()", timeout=30) or {}
            if s.get("ok"):
                novas = s.get("secoes") or []
                if not s.get("ajustes"):   # o Slack não disse o que cada seção mostra: vale o que já se sabia
                    antes = {x.get("id"): x for x in self.store.data.get("secoes") or []}
                    for x in novas:
                        x.update({k: v for k, v in antes.get(x.get("id"), {}).items() if k in ("mostra", "ordem", "recolhida", "fora", "sem_mudas")})
                secoes = self.store.set_secoes(novas)
        except Exception:
            pass
        extras = list(dict.fromkeys(list(self.store.data.get("favoritos") or []) + [
            i for s in self.store.data.get("secoes") or [] if s.get("tipo") in ("standard", "stars")
            for i in s.get("ids") or []]))[:500]
        try:
            r = self._call(f"window.__FIO.recentes(400, {json.dumps(extras)})", timeout=120)
        except Exception:
            return secoes
        if not r or not r.get("ok"):
            return secoes
        return self.store.set_recentes(r.get("conversas", [])) or secoes

    def _notificar(self, titulo: str, corpo: str, tipo: str = "", abrir: Optional[str] = None):
        """Aviso na área de trabalho (só de tarefas). abrir = o que o botão do aviso abre: a conversa ("C123" ou
        "C123:thread") ou a rotina ("rotina:id")."""
        if os.environ.get("FIO_SEM_AVISO") == "1":   # testes: nada de notificação na tela
            return
        cfg = self.store.config()
        if not cfg.get("avisos") or (tipo and not cfg.get("avisar_" + tipo, True)):
            return
        if sistema.WINDOWS:   # aviso do Windows, com o nome e o ícone do Fio (sem o botão)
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
                r = subprocess.run(cmd + ["-A", "abrir=" + T("Abrir"), titulo, corpo],
                                   capture_output=True, text=True, timeout=2 * 3600)
                if "abrir" in (r.stdout or "") and self.abrir_aviso:
                    self.abrir_aviso(abrir)
            except Exception:
                pass
        threading.Thread(target=esperar, daemon=True).start()

    # ---- laço ---------------------------------------------------------------
    def rodar(self):
        threading.Thread(target=self._vigiar_placar, daemon=True).start()
        while not self._stop.is_set():
            try:
                self.ciclo()
            except Exception as e:
                _log("ciclo", e)
                # só a conexão perdida mostra o Slack desconectado (um erro num passo não é queda do Slack)
                if not (self.cdp and self.cdp._alive):
                    try:
                        self.store.set_slack_ok(False)
                        self.on_change()
                    except Exception:
                        pass
            self._esperar()

    PROCURA = 2.0   # sem o Slack, de quanto em quanto tempo o Fio olha se ele abriu

    def _esperar(self):
        """Até o próximo ciclo. O Slack que abre (ou fecha e volta) não espera por ele: o Fio aparece logo."""
        fim = time.monotonic() + self._cadencia
        while not self._stop.is_set():
            falta = fim - time.monotonic()
            if falta <= 0 or self._acordar.wait(min(self.PROCURA, falta)) or self._slack_voltou():
                break
        self._acordar.clear()

    def _slack_voltou(self) -> bool:
        """O Slack que faltava já dá para ler? Só olha a porta neste computador e a sessão na página; nada vai ao Slack."""
        try:
            if not self.cdp or not self.cdp._alive:
                return bool(CDP.pick_slack(PORT))
            if self.store.data.get("slack_ok"):
                return False
            me = self.cdp.evaluate("window.__FIO ? window.__FIO.me() : null", await_promise=False, timeout=2) or {}
            return bool(me.get("userId") and me.get("hasToken") and not me.get("erroLogin"))
        except Exception:
            return False   # ainda fechado, ou abrindo

    def parar(self):
        self.parar_consulta()
        self.limpar_consulta()
        self._stop.set()
        self._acordar.set()
        if self.cdp:
            self.cdp.close()
