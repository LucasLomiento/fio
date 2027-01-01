"""A janela do Fio no Linux. GTK4 gerencia a aplicação com WebKit ou Electron.
O miolo (mensagens da página, ações, estado) está em fio/nucleo.py, igual no Windows.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import time

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Gdk", "4.0")
gi.require_version("WebKit", "6.0")
from gi.repository import Gdk, Gio, GLib, Gtk, WebKit  # noqa: E402

from . import idioma, janela_electron, sistema  # noqa: E402
from .bandeja import Bandeja  # noqa: E402
from .nucleo import UI, Nucleo  # noqa: E402

# Botão direito: só copiar (texto, imagem, link), recortar, colar e selecionar. Sem Voltar, Recarregar (perde os
# anexos) e Inspecionar; com FIO_DEBUG=1 fica o menu inteiro do WebKit.
_MENU = {getattr(WebKit.ContextMenuAction, n, None) for n in (
    "COPY", "CUT", "PASTE", "PASTE_AS_PLAIN_TEXT", "DELETE", "SELECT_ALL",
    "COPY_IMAGE_TO_CLIPBOARD", "COPY_LINK_TO_CLIPBOARD",
    "SPELLING_GUESS", "NO_GUESSES_FOUND", "IGNORE_SPELLING", "LEARN_SPELLING", "IGNORE_GRAMMAR")}


def _e_da_ui(uri) -> bool:
    """O endereço é a página do Fio (o #… não conta)?"""
    try:
        return GLib.filename_from_uri((uri or "").split("#")[0])[0] == UI
    except Exception:
        return False


class FioApp(Gtk.Application, Nucleo):
    titulo = "Fio"
    # começando oculto: sem o ícone da bandeja, ou sem conseguir ler o Slack, até aqui (ms), a janela aparece
    ESPERA_BANDEJA, ESPERA_SLACK = 12000, 15000

    def __init__(self):
        # FIO_APP_ID: o teste usa outro id para não cair no Fio que já está aberto (instância única)
        super().__init__(application_id=os.environ.get("FIO_APP_ID", "io.writechoice.fio"))
        if sistema.previa_temporaria():
            self.titulo = "Fio · Teste"
        self._iniciar_nucleo()
        self.webview = None
        self.win = None
        self.electron = None
        self._oculta = False
        self._contando = False
        self._manter = False
        self._terminando = False
        self._pasta = None     # o seletor de pastas aberto: (o que fazer com a escolha, o diálogo do GTK)

    # ---- janela -------------------------------------------------------------
    def do_activate(self):
        if self.win or self.electron:
            self._apresentar()
            return
        # Uma segunda abertura do atalho chega em do_activate, sem criar outra ponte.
        if os.environ.get("FIO_SEM_BANDEJA") != "1":
            self.bandeja = Bandeja(self.get_dbus_connection(), self._apresentar, self._sair, self._push)
        monitores = Gdk.Display.get_default().get_monitors()
        exe = janela_electron.executavel(m.get_refresh_rate() for m in monitores)
        self._oculta = self._comecar_oculta()
        if self._oculta:
            self.bandeja.ocultou(True)
            self._depois(self.ESPERA_BANDEJA, self._verificar_bandeja)
            self._depois(self.ESPERA_SLACK, lambda: self._oculta and not self.store.data["slack_ok"] and self._apresentar())
        if exe:
            try:
                self.electron = janela_electron.Janela(
                    exe, self.titulo, self._tema["bg"], lambda s: self._na_ui(self._mensagem, s),
                    lambda status: self._na_ui(self._fechou_electron, status),
                    lambda oculta: self._na_ui(self._visibilidade, oculta),
                    lambda sim: self._na_ui(self._minimizada, sim),
                    lambda pasta: self._na_ui(self._escolheu_pasta, pasta), self._oculta)
                self.hold()
                self._depois(12000, self._verificar_janela)
            except OSError:
                pass
        if not self.electron:
            self._abrir_webkit()
        self._ligar_ponte()

    def _comecar_oculta(self) -> bool:
        """Com o Fio dentro do Slack, a janela só abre quando a pessoa pede. A página dela é carregada do mesmo jeito:
        é ela que conta as pendências para a barra do Slack."""
        c = self.store.config()
        if not (self.bandeja and c["boas_vindas"] and c["mostrar_no_slack"] and c["segundo_plano"]) or c["janela_ao_iniciar"]:
            return False
        return self._slack_no_ar()

    def _verificar_janela(self):
        if self.electron and not self._pronto and self.electron.processo.poll() is None:
            self.electron.processo.terminate()

    def _fechou_electron(self, status):
        self.electron = None
        self._pasta = None
        if not self._terminando and (status or not self._pronto):
            # Se o runtime não abriu, use a janela original e a mesma ponte.
            self._pronto = False
            self._abrir_webkit()
        self.release()

    def _abrir_webkit(self):
        self.win = Gtk.ApplicationWindow(application=self)
        self.win.set_title(self.titulo)
        _sz = os.environ.get("FIO_SIZE", "1280x820").split("x")
        self.win.set_default_size(int(_sz[0]), int(_sz[1]))
        self.win.set_decorated(sistema.moldura())
        self.win.set_hide_on_close(self._manter)
        self.win.connect("notify::visible", lambda win, _: self._visibilidade(not win.get_visible()))

        ucm = WebKit.UserContentManager()
        ucm.register_script_message_handler("fio", None)
        ucm.connect("script-message-received", lambda _u, value: self._mensagem(value.to_string())
                    if _e_da_ui(self.webview.get_uri()) else None)

        # campos de data e hora em dd/mm/aaaa e 24 h, mesmo com o sistema em inglês
        try:
            WebKit.WebContext.get_default().set_preferred_languages([idioma.da_web()])
        except Exception:
            pass
        self.webview = WebKit.WebView(user_content_manager=ucm)
        try:
            self.webview.set_background_color(Gdk.RGBA())  # (0,0,0,0) -> transparente
        except Exception:
            pass
        s = self.webview.get_settings()
        try:
            s.set_enable_developer_extras(os.environ.get("FIO_DEBUG") == "1")
            s.set_property("enable-write-console-messages-to-stdout", True)
        except Exception:
            pass
        self._recargas = []
        self.webview.connect("decide-policy", self._decidir)
        self.webview.connect("web-process-terminated", self._web_caiu)
        self.webview.connect("context-menu", self._menu)
        self.webview.load_uri(GLib.filename_to_uri(UI, None))
        self.win.set_child(self.webview)
        if not self._oculta:
            self.win.present()

    def _decidir(self, _web, decisao, tipo):
        # A janela só mostra a página do Fio. Um link solto nela (arrastado de fora) não troca a página: o site
        # receberia os dados da tela e a ponte com o núcleo. Link da web vai para o navegador.
        tipos = (WebKit.PolicyDecisionType.NAVIGATION_ACTION, WebKit.PolicyDecisionType.NEW_WINDOW_ACTION)
        if tipo not in tipos:
            return False
        uri = decisao.get_navigation_action().get_request().get_uri() or ""
        if tipo == WebKit.PolicyDecisionType.NAVIGATION_ACTION and _e_da_ui(uri):
            return False
        decisao.ignore()
        if uri.lower().startswith(("http://", "https://")):
            sistema.abrir(uri)
        return True

    def _web_caiu(self, _web, motivo):
        # O processo da página caiu (memória, GPU): sem recarregar, a janela fica em branco até sair do Fio.
        # No máximo 3 vezes por minuto, para não entrar em laço.
        if self._terminando or motivo == WebKit.WebProcessTerminationReason.TERMINATED_BY_API:
            return
        agora = time.monotonic()
        self._recargas = [t for t in self._recargas if agora - t < 60] + [agora]
        if len(self._recargas) > 3:
            return
        self._pronto = False
        self.webview.load_uri(GLib.filename_to_uri(UI, None))

    def _menu(self, _web, menu, *_):
        if os.environ.get("FIO_DEBUG") == "1":
            return False
        for item in menu.get_items():
            if item.is_separator() or item.get_stock_action() not in _MENU:
                menu.remove(item)
        return not menu.get_n_items()   # nada sobrou: sem menu

    # ---- segundo plano ------------------------------------------------------
    def _push(self, com_tema=False):
        # O painel pode responder antes de o Electron começar a ler o pipe.
        manter = bool(self._pronto and self.bandeja and self.bandeja.ativa and self.store.config()["segundo_plano"])
        if manter != self._manter:
            self._manter = manter
            if self.electron:
                self.electron.enviar(manter=manter)
            elif self.win:
                self.win.set_hide_on_close(manter)
            if not manter and self._oculta:
                self._depois(2000, self._verificar_bandeja)
        # A ponte continua trabalhando. Refaça a tela uma vez ao voltar, sem
        # montar e mandar todos os dados para uma página que ninguém está vendo.
        if self._oculta or self._terminando:
            self._contar()
            self.tela.atualizar()   # a tela dentro do Slack continua valendo com a janela na bandeja
            return False
        return super()._push(com_tema)

    def _contar(self):
        """Na bandeja nada é desenhado, mas quem conta as pendências para a barra do Slack é a página."""
        if self._contando or self._terminando or not self.store.config()["mostrar_no_slack"]:
            return

        def agora():
            self._contando = False
            if self._oculta and self._pronto and not self._terminando:
                self._js("__contar", self._dados())
            return False
        self._contando = True
        self._depois(3000, agora)   # várias mudanças seguidas contam uma vez

    def _visibilidade(self, oculta):
        if self._terminando or self._oculta == oculta:
            return False
        self._oculta = oculta
        if self.bandeja:
            self.bandeja.ocultou(oculta)
        if getattr(self, "bridge", None):
            self.bridge.chat_visivel(not oculta)   # escondida: o chat aberto não lê o Slack a cada 6 s
        if not oculta:
            self._push(com_tema=True)
        elif not self._manter:
            self._depois(2000, self._verificar_bandeja)
        return False

    def _minimizada(self, sim):
        # minimizada (Electron), o chat aberto não relê o Slack a cada 6 s; na bandeja, quem cuida é o _visibilidade
        if getattr(self, "bridge", None) and not self._oculta and not self._terminando:
            self.bridge.chat_visivel(not sim)
        return False

    def _verificar_bandeja(self):
        # Dê tempo ao painel para reiniciar. Sem ícone, recupere a janela.
        if self._oculta and not self._manter and not self._terminando:
            self._apresentar()

    def do_shutdown(self):
        self._terminando = True
        if self.bandeja:
            self.bandeja.fechar()
        if self.electron:
            self.electron.enviar(sair=True)
        if getattr(self, "bridge", None):
            self.bridge.despedir()
        try:
            self.store.save()   # a Atividade e o que mudou desde a última gravação não se perdem ao fechar
        except Exception:
            pass
        Gtk.Application.do_shutdown(self)

    # ---- o que o núcleo pede à janela ---------------------------------------
    def _na_ui(self, fn, *args):
        GLib.idle_add(fn, *args)

    def _depois(self, ms, fn):
        GLib.timeout_add(ms, lambda: (fn(), False)[1])

    def _rodar_js(self, js):
        if self.electron:
            self.electron.enviar(js=js)
        elif self.webview and _e_da_ui(self.webview.get_uri()):   # os dados só vão para a página do Fio
            try:
                self.webview.evaluate_javascript(js, -1, None, None, None, None, None)
            except Exception:
                pass

    def _escolher_pasta(self, titulo, inicial, depois):
        if self._pasta:      # um seletor de cada vez
            depois(None)
            return
        inicial = inicial if isinstance(inicial, str) and os.path.isdir(os.path.expanduser(inicial)) else "~"
        inicial = os.path.expanduser(inicial)
        if self.electron:
            self._pasta = (depois, None)
            self.electron.enviar(pasta={"titulo": titulo, "inicial": inicial})
            return
        # FileChooserNative (e não FileDialog): funciona também no GTK 4.8 e usa o seletor do ambiente quando há um
        d = Gtk.FileChooserNative.new(titulo, None if self._oculta else self.win, Gtk.FileChooserAction.SELECT_FOLDER, None, None)
        d.set_modal(True)
        try:
            d.set_current_folder(Gio.File.new_for_path(inicial))
        except GLib.Error:
            pass
        d.connect("response", lambda x, r: self._escolheu_pasta(
            x.get_file().get_path() if r == Gtk.ResponseType.ACCEPT and x.get_file() else None))
        self._pasta = (depois, d)
        d.show()

    def _escolheu_pasta(self, pasta):
        aberto, self._pasta = self._pasta, None
        if aberto:
            if aberto[1]:
                aberto[1].destroy()
            aberto[0](pasta)
        return False

    def _apresentar(self):
        if self.electron:
            self.electron.enviar(apresentar=True)
        elif self.win:
            self.win.present()
        return False

    def _sair(self):
        self._terminando = True
        self.quit()
        return False

    def _copiar(self, texto):
        # pela área de transferência do GTK (Wayland e X11); sem ela, wl-copy ou xclip
        try:
            cb = Gdk.Display.get_default().get_clipboard()
            cb.set_content(Gdk.ContentProvider.new_for_bytes("text/plain;charset=utf-8",
                                                             GLib.Bytes.new(texto.encode())))
            return
        except Exception:
            pass
        for cmd in (["wl-copy"], ["xclip", "-selection", "clipboard"]):
            if shutil.which(cmd[0]):
                try:
                    subprocess.Popen(cmd, stdin=subprocess.PIPE).communicate(texto.encode())
                    return
                except Exception:
                    continue


def main():
    app = FioApp()
    app.run(None)
    if app._reiniciar or sistema.previa_temporaria():
        # Aguarde a última gravação do perfil da janela antes de reiniciar ou remover a prévia.
        if app.electron:
            try:
                app.electron.processo.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
    if app._reiniciar_previa:
        return sistema.REINICIAR_PREVIA
    if app._reiniciar:
        os.chdir(os.path.dirname(app._reiniciar))
        os.execv(app._reiniciar, [app._reiniciar])


if __name__ == "__main__":
    main()
