"""A tela do Fio dentro do Slack: o que o botão Fio da barra da esquerda abre.

O agente (fio/pagejs/agent.js) põe um quadro vazio por cima da área de trabalho e avisa. Aqui a mesma página da janela
(ui/) é escrita nele, com o ui/js/dentro.js dizendo o que muda lá. Os scripts rodam num mundo à parte, como os de uma
extensão do navegador: o Slack não os enxerga, e nada fica guardado no navegador dele.

A tela tem o próprio envio de dados, só enquanto está aberta: a janela pode estar fechada na bandeja.
"""
from __future__ import annotations

import hashlib
import json
import os
import queue
import re
import threading

from . import agentes, sistema
from .idioma import T
from . import tema as tema_mod
from .bridge import _log
from .cdp import CDPError

PASTA_UI = os.path.join(sistema.AQUI, "ui")
MUNDO, CANAL, QUADRO = "fio", "__fioTela", "fio-tela"
# o que só vale vindo da janela: ela é a dona da conta da barra do Slack e do que o Fio lê sozinho
SO_DA_JANELA = {"pronto", "placar", "chat_vivo"}
# pedidos com número cuja resposta volta sem ele: é de quem pediu por último, como a dos pedidos sem número
DEMORA = {"lembrar", "abrir_dm", "checar", "desagendar", "rotina_escrever"}
# o que chega sem ser resposta de um pedido: vale para a janela e para a tela
PARA_AS_DUAS = {"__escrita", "__consulta", "__resumo", "__atualizacao"}


def _ler(nome: str) -> str:
    with open(os.path.join(PASTA_UI, *nome.split("/")), encoding="utf-8") as f:
        return f.read()


def pagina(idioma: str) -> list[str]:
    """Os scripts que montam a tela, na ordem. O último diz a versão: a tela só está pronta quando ele roda."""
    html = _ler("index.html")
    css = "\n".join(_ler(x) for x in [*re.findall(r'<link rel="stylesheet" href="([^"]+)"', html), "dentro.css"])
    corpo = re.sub(r"<script.*?</script>", "", re.search(r"<body[^>]*>(.*)</body>", html, re.S)[1], flags=re.S)
    nomes = [x for x in re.findall(r'<script src="([^"]+)"', html)
             if not x.startswith("idiomas/") or x == f"idiomas/{idioma}.js"]
    nomes.insert(nomes.index("js/eventos.js"), "js/dentro.js")   # antes de a página começar a rodar
    comeco = f"""(() => {{
      const guardado = new Map([["fio.idioma", {json.dumps(idioma)}]]);
      Object.defineProperty(window, "localStorage", {{configurable: true, value: {{
        getItem: k => guardado.has(k) ? guardado.get(k) : null, setItem: (k, v) => {{ guardado.set(k, String(v)); }},
        removeItem: k => {{ guardado.delete(k); }}}}}});
      window.fioLocal = {{enviar: t => window.{CANAL}(t)}};
      const estilo = document.createElement("style");
      estilo.textContent = {json.dumps(css)};
      document.head.appendChild(estilo);
      document.body.innerHTML = {json.dumps(corpo)};
    }})()"""
    partes = [comeco] + [_ler(x) + f"\n//# sourceURL=fio/{x}" for x in nomes]
    return partes + [f"window.fioDentro = {json.dumps(versao(partes))}; 1"]


def versao(partes: list[str]) -> str:
    return hashlib.sha1("\0".join(partes).encode()).hexdigest()[:12]


class Tela:
    """pedido, mensagem, atualizar e js são chamados na thread da janela; o que fala com o Slack roda numa thread só
    da tela, porque uma chamada espera a resposta da página."""

    def __init__(self, nucleo):
        self._n = nucleo
        self._fila: "queue.Queue" = queue.Queue()
        self._thread = None
        self._onde = None          # (conexão, contexto) da página montada
        self._idioma = None        # o idioma em que ela foi montada
        self._tema: dict = {}
        self._marcada = False
        self.aberta = False
        self._respondendo = False   # atendendo um pedido dela: a resposta é só dela
        self._pedidas: set = set()  # os pedidos dela que ainda não voltaram: o número ou, sem ele, a ação

    # ---- na thread da janela ----------------------------------------------------------------
    def pedido(self, p: dict):
        """O agente abriu ou fechou a tela."""
        self.aberta = bool(p.get("aberta"))
        if self.aberta:
            self._tema = tema_mod.do_slack(bool(p.get("escuro")), p.get("fundo"), p.get("texto"), bool(p.get("letra")))
            self._na_tela(self._montar, self._n.store.config()["idioma"], str(p.get("k") or ""))

    def mensagem(self, txt: str):
        """Um clique dentro da tela. As ações são as da janela."""
        try:
            msg = json.loads(txt)
        except ValueError:
            return False
        a = msg.get("action") if isinstance(msg, dict) else None
        if a == "config":
            mud = msg.get("mudancas")
            if not isinstance(mud, dict):
                return False
            if "agente" in mud:
                # O editor no Slack pode escolher qualquer CLI e os modelos da API já cadastrada.
                # Só a janela local pode autorizar um destino novo para as mensagens e a chave.
                novo = agentes.normalizar(mud["agente"])
                if novo["tipo"] == "api":
                    cfg = self._n.store.config()
                    atual = cfg["agente"]
                    salvo = atual if atual["tipo"] == "api" else cfg.get("perfis_agentes", {}).get("api")
                    if not salvo or novo["url"] != salvo["url"]:
                        self.js("__resultado", {"acao": a, "pedido": msg.get("pedido"), "ok": False,
                                                "error": T("Cadastre o endereço da API na janela do Fio.")}, fechada=True)
                        return False
        if a == "janela":
            self._n._apresentar()
        elif a and a not in SO_DA_JANELA:
            self._respondendo = True
            try:
                self._n._mensagem(txt)
            finally:
                self._respondendo = False
            if a == "abrir_conversa":
                self._na_tela(self._agente, "sair", str(msg.get("channel") or ""))
            elif a == "config" and (msg.get("mudancas") or {}).get("mostrar_no_slack") is False:
                self._n._apresentar()   # a tela acaba de sair do Slack: sobra a janela
        return False

    def abrir(self, k: str) -> bool:
        """Mostra a tela no Slack em k (uma rotina, uma pendência). False: não há Slack conectado ou o botão está desligado."""
        if not (self._n.store.data.get("slack_ok") and self._n.store.config()["mostrar_no_slack"]):
            return False
        self._na_tela(self._agente, "abrir", k)
        return True

    def pediu(self, msg: dict):
        """Todo pedido passa por aqui, da janela ou da tela, para a resposta voltar a quem pediu."""
        a = msg.get("action")
        chaves = {x for x in (msg.get("pedido") or a, a in DEMORA and a, a == "consultar" and msg.get("id")) if x}
        if self._respondendo:
            self._pedidas |= chaves
        else:
            self._pedidas -= chaves

    def evento(self, nome: str, dados: dict):
        if nome not in PARA_AS_DUAS:
            return
        self.js(nome, dados, fechada=True)
        if nome == "__consulta" and "ok" in dados and dados.get("id") in self._pedidas:
            self._pedidas.discard(dados["id"])
            # a pessoa voltou para o Slack enquanto o Claude trabalhava: o botão Fio avisa. Quem sabe se a tela está
            # aberta é a página (aqui a notícia de que ela fechou pode chegar depois da resposta)
            self._na_tela(self._agente, "pronta", "")

    def atualizar(self):
        """Algo mudou no Fio: várias mudanças seguidas viram um envio só."""
        if self.aberta and self._onde and not self._marcada:
            self._marcada = True
            self._n._depois(80, self._mandar)

    def _mandar(self, k=""):
        self._marcada = False
        if not self.aberta or not self._onde:
            return False
        idioma = self._n.store.config()["idioma"]
        if idioma != self._idioma:
            self._na_tela(self._montar, idioma, k)
            return False
        self.js("__render", {**self._n._dados(), "theme": self._tema})
        if k:
            self.js("__ir", {"k": k})
        return False

    def js(self, nome: str, dados, fechada=False):
        """fechada: vale também com a tela fechada, que continua montada (a resposta de um pedido não se perde)."""
        if self._onde and (self.aberta or fechada):
            self._na_tela(self._rodar, f"window.{nome} && window.{nome}("
                          + json.dumps(json.dumps(dados, ensure_ascii=False)) + ")")

    def resultado(self, r: dict) -> bool:
        """True: foi a tela que pediu, e a janela não precisa saber."""
        chaves = {r.get("pedido"), r.get("acao")} & self._pedidas
        if not (self._respondendo or chaves):
            return False
        self._pedidas -= chaves
        if r.get("acao") == "config" and r.get("ok") and self._marcada:
            # O botão de salvar só volta a responder depois que a tela souber qual perfil foi salvo.
            self._mandar()
        self.js("__resultado", r, fechada=True)
        return True

    # ---- na thread da tela ------------------------------------------------------------------
    def _na_tela(self, fn, *args):
        if not self._thread:
            self._thread = threading.Thread(target=self._laco, daemon=True, name="fio-tela")
            self._thread.start()
        self._fila.put((fn, args))

    def _laco(self):
        while True:
            fn, args = self._fila.get()
            try:
                fn(*args)
            except Exception as e:   # o Slack recarregou ou caiu: ao abrir de novo, a tela é montada de novo
                self._onde = None
                _log("tela no Slack", e)

    def _montar(self, idioma: str, k: str):
        cdp = getattr(self._n.bridge, "cdp", None)
        if not cdp or not cdp._alive:
            return
        filhos = cdp.call("Page.getFrameTree")["frameTree"].get("childFrames") or []
        quadro = next((f["frame"]["id"] for f in filhos if f["frame"].get("name") == QUADRO), None)
        if not quadro:
            return
        contexto = cdp.call("Page.createIsolatedWorld", {"frameId": quadro, "worldName": MUNDO})["executionContextId"]
        if self._onde != (cdp, contexto):   # na mesma página, religar perderia um clique feito neste instante
            # o canal só entra num mundo que já existe, e pedir de novo sem tirar antes não faz nada num quadro novo
            cdp.call("Runtime.removeBinding", {"name": CANAL})
            cdp.call("Runtime.addBinding", {"name": CANAL, "executionContextName": MUNDO})
        partes = pagina(idioma)
        tem = cdp.evaluate("window.fioDentro || (window.fioLocal ? 'pela metade' : '')", await_promise=False, contexto=contexto)
        if tem and tem != versao(partes[:-1]):
            self._onde = None
            self._agente("nova", k)   # outro idioma, ou a página de um Fio anterior: um quadro novo começa do zero
            return
        if not tem:
            for parte in partes:
                cdp.evaluate(parte, await_promise=False, contexto=contexto)
        self._idioma, self._onde = idioma, (cdp, contexto)
        self._n._na_ui(self._mandar, k)

    def _rodar(self, js: str):
        if self._onde:
            cdp, contexto = self._onde
            try:
                cdp.evaluate(js, await_promise=False, timeout=10, contexto=contexto)
            except CDPError as e:
                if not str(e).startswith("JS:"):   # um erro da própria página não desliga a tela
                    raise
                _log("tela no Slack", e)

    def _agente(self, acao: str, valor: str):
        cdp = getattr(self._n.bridge, "cdp", None)
        if cdp and cdp._alive:
            cdp.evaluate(f"window.__FIO && window.__FIO.tela && window.__FIO.tela({json.dumps(acao)}, {json.dumps(valor)})",
                         await_promise=False, timeout=8)
