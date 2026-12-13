"""A janela do Fio no Windows: a mesma página (ui/) num WebView2 (o motor do Edge, que já vem no Windows),
pelo pywebview. O miolo é o mesmo do Linux (fio/nucleo.py).

A página manda as mensagens por window.pywebview.api.msg(json); elas entram numa fila e rodam uma de
cada vez numa thread só (como no laço do GTK), e o JavaScript de volta sai dessa mesma thread.
"""
from __future__ import annotations

import ctypes
import os
import queue
import sys
import threading

from . import sistema
from .nucleo import UI, Nucleo

TITULO = "Fio"


class _Api:
    """O que a página enxerga em window.pywebview.api (só o msg: o resto fica escondido com _)."""

    def __init__(self, app):
        self._app = app

    def msg(self, texto):
        self._app._na_ui(self._app._mensagem, texto)


class FioWin(Nucleo):
    def __init__(self):
        self._iniciar_nucleo()
        self.janela = None
        self._fila: "queue.Queue" = queue.Queue()
        threading.Thread(target=self._laco, daemon=True, name="fio-ui").start()

    # ---- a thread da janela ------------------------------------------------------------------
    def _laco(self):
        while True:
            fn, args = self._fila.get()
            try:
                fn(*args)
            except Exception as e:   # uma ação com erro não pode parar a janela
                _log(f"erro em {getattr(fn, '__name__', fn)}: {e!r}")

    def _na_ui(self, fn, *args):
        self._fila.put((fn, args))

    def _depois(self, ms, fn):
        t = threading.Timer(ms / 1000, lambda: self._na_ui(fn))
        t.daemon = True
        t.start()

    def _rodar_js(self, js):
        if not self.janela:
            return
        try:
            if hasattr(self.janela, "run_js"):
                self.janela.run_js(js)
            else:
                self.janela.evaluate_js(js)
        except Exception as e:
            _log(f"js: {e!r}")

    def _apresentar(self):
        try:
            if self.janela:
                self.janela.restore()
                self.janela.show()
            _trazer_para_frente()
        except Exception:
            pass
        return False

    def _sair(self):
        try:
            if self.janela:
                self.janela.destroy()
        except Exception as e:
            _log(f"sair: {e!r}")

    def _copiar(self, texto):
        try:
            sistema.copiar_windows(texto)
        except Exception as e:
            _log(f"copiar: {e!r}")

    # ---- abrir -------------------------------------------------------------------------------
    def rodar(self):
        import webview

        sz = os.environ.get("FIO_SIZE", "1280x820").split("x")
        fundo = _cor_hex((self._tema or {}).get("bg")) or "#000000"
        self.janela = webview.create_window(
            TITULO, url=UI, js_api=_Api(self), width=int(sz[0]), height=int(sz[1]), min_size=(960, 620),
            background_color=fundo, text_select=True)
        self.janela.events.shown += lambda: _barra_escura(fundo)
        dados_web = os.path.join(sistema.pasta_dados(), "webview")
        os.makedirs(dados_web, exist_ok=True)
        # private_mode=False: a página guarda as escolhas (tela aberta, seções recolhidas) entre uma vez e outra
        webview.start(self._ligar_ponte, private_mode=False, storage_path=dados_web,
                      debug=os.environ.get("FIO_DEBUG") == "1")


# ---- Windows: instância única, barra de título escura, trazer para a frente --------------------
def _log(texto: str) -> None:
    try:
        os.makedirs(sistema.pasta_dados(), exist_ok=True)
        with open(os.path.join(sistema.pasta_dados(), "fio.log"), "a", encoding="utf-8") as f:
            import time
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + texto + "\n")
    except Exception:
        pass


def _cor_hex(c) -> str | None:
    c = str(c or "")
    return c[:7] if c.startswith("#") and len(c) >= 7 else None


def _hwnd() -> int:
    return ctypes.windll.user32.FindWindowW(None, TITULO) or 0


def _trazer_para_frente() -> None:
    h = _hwnd()
    if h:
        ctypes.windll.user32.ShowWindow(h, 9)   # SW_RESTORE
        ctypes.windll.user32.SetForegroundWindow(h)


def _barra_escura(fundo: str) -> None:
    """A barra de título do Windows com a cor do Fio (modo escuro + a cor do fundo, no Windows 11)."""
    h = _hwnd()
    if not h:
        return
    dwm = ctypes.windll.dwmapi
    um = ctypes.c_int(1)
    dwm.DwmSetWindowAttribute(h, 20, ctypes.byref(um), 4)          # DWMWA_USE_IMMERSIVE_DARK_MODE
    try:
        r, g, b = int(fundo[1:3], 16), int(fundo[3:5], 16), int(fundo[5:7], 16)
        cor = ctypes.c_uint(r | (g << 8) | (b << 16))                # COLORREF = 0x00BBGGRR
        dwm.DwmSetWindowAttribute(h, 35, ctypes.byref(cor), 4)     # DWMWA_CAPTION_COLOR
        borda = ctypes.c_uint(0x00303030)
        dwm.DwmSetWindowAttribute(h, 34, ctypes.byref(borda), 4)   # DWMWA_BORDER_COLOR
    except Exception:
        pass


def _ja_aberto() -> bool:
    """Instância única: se o Fio já está aberto, traz a janela dele para a frente."""
    nome = "Local\\" + os.environ.get("FIO_APP_ID", sistema.AUMID)
    ctypes.windll.kernel32.CreateMutexW(None, False, nome)
    if ctypes.windll.kernel32.GetLastError() == 183:   # ERROR_ALREADY_EXISTS
        _trazer_para_frente()
        return True
    return False


def main():
    if _ja_aberto():
        return 0
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(sistema.AUMID)
    except Exception:
        pass
    # aberto pelo menu Iniciar, o PATH pode não ter a pasta do claude do instalador oficial
    extra = os.path.expanduser("~\\.local\\bin")
    if os.path.isdir(extra) and extra.lower() not in os.environ.get("PATH", "").lower():
        os.environ["PATH"] = os.environ.get("PATH", "") + os.pathsep + extra
    try:
        FioWin().rodar()
    except Exception as e:
        _log(f"não abriu: {e!r}")
        raise
    return 0


if __name__ == "__main__":
    sys.exit(main())
