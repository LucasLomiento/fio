"""A janela do Fio no Windows: a mesma página (ui/) num WebView2 (o motor do Edge, que já vem no Windows),
pelo pywebview. O miolo é o mesmo do Linux (fio/nucleo.py).

A página manda as mensagens por window.pywebview.api.msg(json); elas entram numa fila e rodam uma de
cada vez numa thread só (como no laço do GTK), e o JavaScript de volta sai dessa mesma thread.
"""
from __future__ import annotations

import ctypes
import os
import queue
import re
import sys
import threading
import types

from . import idioma, sistema
from .nucleo import UI, Nucleo

TITULO = "Fio"
# Botão direito: só copiar (texto, imagem, link), recortar, colar e selecionar, como no Linux. O pywebview desliga
# o menu do WebView2 fora do modo debug, e o menu inteiro tem Voltar, Recarregar, Salvar como…
_MENU = {"copy", "cut", "paste", "pasteAndMatchStyle", "selectAll", "copyImage", "copyLinkLocation"}
_ARGS_WEB = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"


class _Api:
    """O que a página enxerga em window.pywebview.api (só o msg: o resto fica escondido com _)."""

    def __init__(self, app):
        self._app = app

    def msg(self, texto):
        self._app._na_ui(self._app._mensagem, texto)


class FioWin(Nucleo):
    def __init__(self):
        self._iniciar_nucleo()
        # o Fio não tem ícone na bandeja do Windows: fechar a janela encerra o Fio (os Ajustes dizem isso)
        self.bandeja = types.SimpleNamespace(ativa=False)
        self._menu_ligado = False
        self._args_web: list = []   # o valor de antes da variável do WebView2, até a página carregar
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

    def _push(self, com_tema=False):
        if com_tema and self.janela:
            _pintar_barra(self._tema)   # a aparência mudou nos Ajustes: a barra de título acompanha
        return super()._push(com_tema)

    def _minimizada(self, sim):
        # minimizada, o chat aberto não relê o Slack a cada 6 s; ao voltar, relê uma vez, na hora
        if self.bridge:
            self.bridge.chat_visivel(not sim)
        return False

    def _ligar_menu(self):
        """O botão direito do WebView2 só com o menu de editar (com FIO_DEBUG=1, o pywebview mostra o inteiro)."""
        if self._menu_ligado or not self.janela or os.environ.get("FIO_DEBUG") == "1":
            return
        self._menu_ligado = True
        try:
            from System import Action   # o pythonnet do pywebview
            form = self.janela.native

            def ligar():   # na thread da janela, como o WebView2 exige
                try:
                    web = (next((c for c in form.Controls if getattr(c, "CoreWebView2", None) is not None), None)
                           or getattr(getattr(form, "browser", None), "webview", None))
                    web.CoreWebView2.ContextMenuRequested += _menu_de_editar
                    web.CoreWebView2.Settings.AreDefaultContextMenusEnabled = True
                except Exception as e:
                    _log(f"menu: {e!r}")
            form.BeginInvoke(Action(ligar))   # sem esperar: a thread da janela nunca fica presa nesta
        except Exception as e:
            _log(f"menu: {e!r}")

    def _carregou(self):
        """A página carregou (o pywebview avisa a cada navegação)."""
        if self._args_web:
            # o WebView2 já abriu com o --lang: a variável volta ao que era, uma vez só, e o que o Fio abre (o Slack,
            # o Claude, um anexo no Office) não a herda
            antes = self._args_web.pop()
            if antes is None:
                os.environ.pop(_ARGS_WEB, None)
            else:
                os.environ[_ARGS_WEB] = antes
        self._ligar_menu()

    # ---- abrir -------------------------------------------------------------------------------
    def rodar(self):
        import webview

        sz = os.environ.get("FIO_SIZE", "1280x820").split("x")
        fundo = _cor_hex((self._tema or {}).get("bg")) or "#000000"
        self.janela = webview.create_window(
            TITULO, url=UI, js_api=_Api(self), width=int(sz[0]), height=int(sz[1]), min_size=(960, 620),
            background_color=fundo, text_select=True)
        self.janela.events.shown += lambda: _pintar_barra(self._tema)
        self.janela.events.loaded += lambda: self._carregou()
        # (sem parâmetros: o pywebview passa a janela a quem tem algum)
        for nome, fn in (("minimized", lambda: self._na_ui(self._minimizada, True)),
                         ("restored", lambda: self._na_ui(self._minimizada, False)),
                         ("maximized", lambda: self._na_ui(self._minimizada, False))):
            evento = getattr(self.janela.events, nome, None)
            if evento is not None:
                evento += fn
        # campos de data e hora em dd/mm/aaaa e 24 h, mesmo com o Windows em inglês (o WebView2 segue o idioma do
        # Windows). Soma ao que já houver: o teste/rodar_windows.py põe ali a porta do DevTools. Volta ao que era
        # quando a página carrega (_carregou).
        args = os.environ.get(_ARGS_WEB)
        if "--lang=" not in (args or ""):
            self._args_web.append(args)
            # a variável pode valer no lugar dos argumentos que o próprio pywebview passa: repete o dele (sem o
            # "elástico" ao rolar além do fim), para nada mudar além do idioma
            os.environ[_ARGS_WEB] = ((args or "") + f" --lang={idioma.da_web()} --disable-features=ElasticOverscroll").strip()
        dados_web = os.path.join(sistema.pasta_dados(), "webview")
        os.makedirs(dados_web, exist_ok=True)
        # private_mode=False: a página guarda as escolhas (tela aberta, seções recolhidas) entre uma vez e outra
        webview.start(self._ligar_ponte, private_mode=False, storage_path=dados_web,
                      debug=os.environ.get("FIO_DEBUG") == "1")
        # a janela fechou (sem bandeja no Windows, é o fim do Fio): a Atividade e o que mudou desde a última
        # gravação vão para o disco, como no Linux ao fechar
        if self.bridge:
            self.bridge.despedir()
        try:
            self.store.save()
        except Exception as e:
            _log(f"gravar ao fechar: {e!r}")


# ---- Windows: instância única, barra de título escura, trazer para a frente --------------------
def _log(texto: str) -> None:
    try:
        os.makedirs(sistema.pasta_dados(), exist_ok=True)
        with open(os.path.join(sistema.pasta_dados(), "fio.log"), "a", encoding="utf-8") as f:
            import time
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + texto + "\n")
    except Exception:
        pass


def _rgb(c) -> tuple[int, int, int] | None:
    """Uma cor do tema (#rrggbb, #rrggbbaa ou o rgba() do tema do Zed) em (r, g, b)."""
    c = str(c or "").strip()
    if re.fullmatch(r"#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?", c):
        return int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16)
    m = re.fullmatch(r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,[^)]*)?\)", c)
    return (min(int(m[1]), 255), min(int(m[2]), 255), min(int(m[3]), 255)) if m else None


def _cor_hex(c) -> str | None:
    rgb = _rgb(c)
    return "#%02x%02x%02x" % rgb if rgb else None


def _hwnd(proprio: bool = False) -> int:
    """A janela do Fio, pelo título. Uma pasta "Fio" aberta no Explorador tem o mesmo título: vale a janela deste
    processo (proprio=True) ou uma do WinForms (a do pywebview); sem nenhuma assim, a primeira com o título."""
    u32 = ctypes.windll.user32
    u32.FindWindowExW.restype = ctypes.c_void_p
    u32.FindWindowExW.argtypes = (ctypes.c_void_p, ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_wchar_p)
    classe, pid = ctypes.create_unicode_buffer(256), ctypes.c_ulong()
    h, primeira = None, 0
    for _ in range(64):
        h = u32.FindWindowExW(None, h, None, TITULO)
        if not h:
            break
        primeira = primeira or h
        if proprio:
            u32.GetWindowThreadProcessId(ctypes.c_void_p(h), ctypes.byref(pid))
            if pid.value == os.getpid():
                return h
        else:
            u32.GetClassNameW(ctypes.c_void_p(h), classe, 256)
            if classe.value.startswith("WindowsForms"):
                return h
    return 0 if proprio else primeira


def _trazer_para_frente() -> None:
    h = _hwnd()
    if h:
        u32 = ctypes.windll.user32
        # SW_RESTORE só na minimizada: numa janela maximizada, ele a tiraria do maximizado
        u32.ShowWindow(ctypes.c_void_p(h), 9 if u32.IsIconic(ctypes.c_void_p(h)) else 5)   # SW_RESTORE, SW_SHOW
        u32.SetForegroundWindow(ctypes.c_void_p(h))


def _pintar_barra(tema: dict | None) -> None:
    """A barra de título do Windows com as cores do tema: o modo escuro só nos temas escuros (no Claro, o padrão,
    o texto e os botões da barra ficariam brancos sobre o fundo claro) e, no Windows 11, o fundo e o texto do Fio."""
    try:
        h = _hwnd(proprio=True)
        if not h:
            return
        tema = tema or {}
        dwm, alvo = ctypes.windll.dwmapi, ctypes.c_void_p(h)
        escuro = tema.get("esquema") != "light"
        modo = ctypes.c_int(1 if escuro else 0)
        dwm.DwmSetWindowAttribute(alvo, 20, ctypes.byref(modo), 4)                # DWMWA_USE_IMMERSIVE_DARK_MODE
        for atributo, cor in ((35, tema.get("bg")), (36, tema.get("fg"))):       # DWMWA_CAPTION_COLOR, _TEXT_COLOR
            rgb = _rgb(cor)
            if rgb:
                ref = ctypes.c_uint(rgb[0] | (rgb[1] << 8) | (rgb[2] << 16))       # COLORREF = 0x00BBGGRR
                dwm.DwmSetWindowAttribute(alvo, atributo, ctypes.byref(ref), 4)
        borda = ctypes.c_uint(0x00303030 if escuro else 0xFFFFFFFF)                # no claro, a do Windows
        dwm.DwmSetWindowAttribute(alvo, 34, ctypes.byref(borda), 4)               # DWMWA_BORDER_COLOR
    except Exception as e:
        _log(f"barra: {e!r}")


def _menu_de_editar(_origem, args) -> None:
    """O menu do botão direito do WebView2 só com os itens de editar; sem nenhum, nada aparece."""
    try:
        itens = args.MenuItems
        for i in range(itens.Count - 1, -1, -1):
            if itens[i].Name not in _MENU:
                itens.RemoveAt(i)
        if not itens.Count:
            args.Handled = True
    except Exception as e:
        _log(f"menu: {e!r}")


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
