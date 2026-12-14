"""A janela do Fio no Linux. GTK4 gerencia a aplicação com WebKit ou Electron.
O miolo (mensagens da página, ações, estado) está em fio/nucleo.py, igual no Windows.
"""
from __future__ import annotations

import os
import shutil
import subprocess

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Gdk", "4.0")
gi.require_version("WebKit", "6.0")
from gi.repository import Gdk, GLib, Gtk, WebKit  # noqa: E402

from . import janela_electron  # noqa: E402
from .bandeja import Bandeja  # noqa: E402
from .nucleo import UI, Nucleo  # noqa: E402


class FioApp(Gtk.Application, Nucleo):
    titulo = "Fio"

    def __init__(self):
        # FIO_APP_ID: o teste usa outro id para não cair no Fio que já está aberto (instância única)
        super().__init__(application_id=os.environ.get("FIO_APP_ID", "io.writechoice.fio"))
        self._iniciar_nucleo()
        self.webview = None
        self.win = None
        self.electron = None
        self._oculta = False
        self._manter = False
        self._terminando = False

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
        if exe:
            try:
                self.electron = janela_electron.Janela(
                    exe, self.titulo, self._tema["bg"], lambda s: self._na_ui(self._mensagem, s),
                    lambda status: self._na_ui(self._fechou_electron, status),
                    lambda oculta: self._na_ui(self._visibilidade, oculta))
                self.hold()
                self._depois(12000, self._verificar_janela)
            except OSError:
                pass
        if not self.electron:
            self._abrir_webkit()
        self._ligar_ponte()

    def _verificar_janela(self):
        if self.electron and not self._pronto and self.electron.processo.poll() is None:
            self.electron.processo.terminate()

    def _fechou_electron(self, status):
        self.electron = None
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
        self.win.set_decorated(False)
        self.win.set_hide_on_close(self._manter)
        self.win.connect("notify::visible", lambda win, _: self._visibilidade(not win.get_visible()))

        ucm = WebKit.UserContentManager()
        ucm.register_script_message_handler("fio", None)
        ucm.connect("script-message-received", lambda _u, value: self._mensagem(value.to_string()))

        self.webview = WebKit.WebView(user_content_manager=ucm)
        try:
            self.webview.set_background_color(Gdk.RGBA())  # (0,0,0,0) -> transparente
        except Exception:
            pass
        s = self.webview.get_settings()
        try:
            s.set_enable_developer_extras(True)
            s.set_property("enable-write-console-messages-to-stdout", True)
        except Exception:
            pass
        self.webview.load_uri("file://" + UI)
        self.win.set_child(self.webview)
        self.win.present()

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
            return False
        return super()._push(com_tema)

    def _visibilidade(self, oculta):
        if self._terminando or self._oculta == oculta:
            return False
        self._oculta = oculta
        if self.bandeja:
            self.bandeja.ocultou(oculta)
        if not oculta:
            self._push(com_tema=True)
        elif not self._manter:
            self._depois(2000, self._verificar_bandeja)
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
        Gtk.Application.do_shutdown(self)

    # ---- o que o núcleo pede à janela ---------------------------------------
    def _na_ui(self, fn, *args):
        GLib.idle_add(fn, *args)

    def _depois(self, ms, fn):
        GLib.timeout_add(ms, lambda: (fn(), False)[1])

    def _rodar_js(self, js):
        if self.electron:
            self.electron.enviar(js=js)
        elif self.webview:
            try:
                self.webview.evaluate_javascript(js, -1, None, None, None, None, None)
            except Exception:
                pass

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
    if app._reiniciar:
        # Reusar o processo mantém o Fio na unidade de sessão que abriu a janela.
        if app.electron:
            try:
                app.electron.processo.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
        os.chdir(os.path.dirname(app._reiniciar))
        os.execv(app._reiniciar, [app._reiniciar])


if __name__ == "__main__":
    main()
