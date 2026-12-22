"""Ícone da bandeja no Linux usando o barramento da sessão e o laço do GTK.

A mesma instância do Fio atende o StatusNotifierItem e o menu, inclusive
quando a janela é Electron. O painel pode entrar e sair depois do aplicativo.
"""
from __future__ import annotations

from pathlib import Path

import gi

gi.require_version("GdkPixbuf", "2.0")
from gi.repository import GdkPixbuf, Gio, GLib  # noqa: E402

from .idioma import T  # noqa: E402

_OBSERVADOR = "org.kde.StatusNotifierWatcher"
_ITEM = "org.kde.StatusNotifierItem"
_MENU = "com.canonical.dbusmenu"
_CAMINHO = "/StatusNotifierItem"
_MENU_CAMINHO = "/Menu"
_UI = Path(__file__).resolve().parent.parent / "ui"
_V = GLib.Variant

# O painel lê o ícone e chama Activate no clique. O clique direito usa um
# menu D-Bus fixo, inclusive no Wayland, sem abrir outro popup do GTK.
_INTERFACES = Gio.DBusNodeInfo.new_for_xml("""
<node>
  <interface name="org.kde.StatusNotifierItem">
    <property name="Id" type="s" access="read"/>
    <property name="Title" type="s" access="read"/>
    <property name="Category" type="s" access="read"/>
    <property name="Status" type="s" access="read"/>
    <property name="WindowId" type="u" access="read"/>
    <property name="IconName" type="s" access="read"/>
    <property name="IconThemePath" type="s" access="read"/>
    <property name="IconPixmap" type="a(iiay)" access="read"/>
    <property name="ToolTip" type="(sa(iiay)ss)" access="read"/>
    <property name="ItemIsMenu" type="b" access="read"/>
    <property name="Menu" type="o" access="read"/>
    <method name="Activate"><arg type="i"/><arg type="i"/></method>
    <method name="SecondaryActivate"><arg type="i"/><arg type="i"/></method>
    <method name="ContextMenu"><arg type="i"/><arg type="i"/></method>
    <method name="Scroll"><arg type="i"/><arg type="s"/></method>
    <signal name="NewToolTip"/>
  </interface>
  <interface name="com.canonical.dbusmenu">
    <property name="Version" type="u" access="read"/>
    <property name="TextDirection" type="s" access="read"/>
    <property name="Status" type="s" access="read"/>
    <property name="IconThemePath" type="as" access="read"/>
    <method name="GetLayout">
      <arg type="i"/><arg type="i"/><arg type="as"/>
      <arg type="u" direction="out"/><arg type="(ia{sv}av)" direction="out"/>
    </method>
    <method name="GetGroupProperties">
      <arg type="ai"/><arg type="as"/><arg type="a(ia{sv})" direction="out"/>
    </method>
    <method name="GetProperty">
      <arg type="i"/><arg type="s"/><arg type="v" direction="out"/>
    </method>
    <method name="Event"><arg type="i"/><arg type="s"/><arg type="v"/><arg type="u"/></method>
    <method name="EventGroup"><arg type="a(isvu)"/><arg type="ai" direction="out"/></method>
    <method name="AboutToShow"><arg type="i"/><arg type="b" direction="out"/></method>
    <method name="AboutToShowGroup">
      <arg type="ai"/><arg type="ai" direction="out"/><arg type="ai" direction="out"/>
    </method>
  </interface>
</node>
""")

_OPCOES = (0, 1, 2)   # o menu, "Abrir o Fio" e "Sair do Fio"


def _opcao(item):
    if item == 0:
        return {"children-display": _V("s", "submenu")}
    return {"label": _V("s", {1: T("Abrir o Fio"), 2: T("Sair do Fio")}[item])}


def _propriedades(item, nomes):
    return {k: v for k, v in _opcao(item).items() if not nomes or k in nomes}


def _icone():
    """Use o ícone colorido em ARGB nos painéis que não leem ícones simbólicos."""
    try:
        imagem = GdkPixbuf.Pixbuf.new_from_file_at_scale(str(_UI / "fio.svg"), 32, 32, True)
        rgba = imagem.get_pixels()
        if imagem.get_has_alpha() and len(rgba) == 32 * 32 * 4:
            argb = bytearray(len(rgba))
            argb[0::4], argb[1::4], argb[2::4], argb[3::4] = rgba[3::4], rgba[0::4], rgba[1::4], rgba[2::4]
            return [(32, 32, bytes(argb))]
    except (GLib.Error, ImportError):
        pass
    return []


class Bandeja:
    def __init__(self, conexao, abrir, sair, ao_mudar):
        self.ativa = False
        self._bus = conexao
        self._abrir = abrir
        self._sair = sair
        self._ao_mudar = ao_mudar
        self._objetos = []
        self._proxy = None
        self._tentativa = 0
        self._repetir = 0
        self._cancelar = Gio.Cancellable()
        self._oculta = False
        self._revisao = 1
        if not conexao:
            return
        self._props = {
            _ITEM: {
                "Category": _V("s", "ApplicationStatus"), "Id": _V("s", "fio"),
                "Title": _V("s", "Fio"), "Status": _V("s", "Active"), "WindowId": _V("u", 0),
                "IconName": _V("s", "fio-symbolic"), "IconThemePath": _V("s", str(_UI)),
                "IconPixmap": _V("a(iiay)", _icone()), "ToolTip": self._dica(),
                "ItemIsMenu": _V("b", False), "Menu": _V("o", _MENU_CAMINHO),
            },
            _MENU: {
                "Version": _V("u", 3), "TextDirection": _V("s", "ltr"),
                "Status": _V("s", "normal"), "IconThemePath": _V("as", []),
            },
        }
        try:
            for caminho, nome in ((_MENU_CAMINHO, _MENU), (_CAMINHO, _ITEM)):
                obj = conexao.register_object(caminho, _INTERFACES.lookup_interface(nome),
                                              self._chamada, self._propriedade, None)
                self._objetos.append(obj)
            Gio.DBusProxy.new(conexao, Gio.DBusProxyFlags.DO_NOT_AUTO_START, None, _OBSERVADOR,
                              "/StatusNotifierWatcher", _OBSERVADOR, self._cancelar, self._conectou)
        except GLib.Error:
            self.fechar()

    def _conectou(self, origem, resultado):
        try:
            proxy = Gio.DBusProxy.new_finish(resultado)
        except GLib.Error:
            return
        if self._cancelar.is_cancelled():
            return
        self._proxy = proxy
        proxy.connect("notify::g-name-owner", self._novo_observador)
        proxy.connect("g-signal", self._sinal)
        self._registrar()

    def _novo_observador(self, *_):
        # A confirmação do painel anterior não vale para o substituto.
        self._mudar(False)
        self._registrar()

    def _sinal(self, proxy, emissor, nome, parametros):
        if nome == "StatusNotifierHostRegistered" and not self.ativa:
            self._registrar()
        elif nome == "StatusNotifierHostUnregistered":
            self._registrar()

    def _mudar(self, ativa):
        if self.ativa != ativa:
            self.ativa = ativa
            self._ao_mudar()

    def _registrar(self):
        if self._repetir:
            GLib.source_remove(self._repetir)
            self._repetir = 0
        self._tentativa += 1
        if not self._proxy or not self._proxy.get_name_owner():
            return
        # Só permita esconder a janela depois que um painel aceitar o ícone.
        self._proxy.call("org.freedesktop.DBus.Properties.Get",
                         _V("(ss)", (_OBSERVADOR, "IsStatusNotifierHostRegistered")),
                         Gio.DBusCallFlags.NONE, 2500, self._cancelar, self._painel, self._tentativa)

    def _painel(self, proxy, resultado, tentativa):
        if tentativa != self._tentativa:
            return
        try:
            if not proxy.call_finish(resultado).unpack()[0]:
                self._mudar(False)
                return
        except GLib.Error:
            self._tentar_de_novo()
            return
        if self.ativa:
            # Um dos painéis saiu, mas outro ainda exibe o mesmo registro.
            return
        proxy.call("RegisterStatusNotifierItem", _V("(s)", (_CAMINHO,)),
                   Gio.DBusCallFlags.NONE, 2500, self._cancelar, self._registrada, tentativa)

    def _registrada(self, proxy, resultado, tentativa):
        if tentativa != self._tentativa:
            return
        try:
            proxy.call_finish(resultado)
        except GLib.Error:
            self._tentar_de_novo()
            return
        self._mudar(True)

    def _tentar_de_novo(self):
        self._mudar(False)

        def repetir():
            self._repetir = 0
            self._registrar()
            return False
        self._repetir = GLib.timeout_add_seconds(10, repetir)

    def _dica(self):
        titulo = T("Fio em segundo plano") if self._oculta else "Fio"
        return _V("(sa(iiay)ss)", ("fio", [], titulo, T("Clique para abrir. Botão direito para sair.")))

    def ocultou(self, oculta):
        if self._oculta == oculta or not self._objetos:
            return
        self._oculta = oculta
        self._mostrar_dica()

    def traduzir(self):
        """O idioma mudou: a dica e o menu de novo (quem mostra a bandeja guarda o menu até a revisão subir)."""
        if not self._objetos:
            return
        self._mostrar_dica()
        self._revisao += 1
        if self.ativa and not self._bus.is_closed():
            self._bus.emit_signal(None, _MENU_CAMINHO, _MENU, "LayoutUpdated", _V("(ui)", (self._revisao, 0)))

    def _mostrar_dica(self):
        dica = self._dica()
        self._props[_ITEM]["ToolTip"] = dica
        if self.ativa and not self._bus.is_closed():
            self._bus.emit_signal(None, _CAMINHO, _ITEM, "NewToolTip", None)
            self._bus.emit_signal(None, _CAMINHO, "org.freedesktop.DBus.Properties", "PropertiesChanged",
                                  _V("(sa{sv}as)", (_ITEM, {"ToolTip": dica}, [])))

    def _propriedade(self, conexao, emissor, caminho, interface, nome):
        return self._props[interface].get(nome)

    def _chamada(self, conexao, emissor, caminho, interface, metodo, dados, chamada):
        args = dados.unpack()
        if interface == _ITEM:
            chamada.return_value(None)
            if metodo in ("Activate", "SecondaryActivate"):
                self._abrir()
            return
        if metodo in ("Event", "EventGroup"):
            eventos = [args] if metodo == "Event" else args[0]
            erros = [e[0] for e in eventos if e[0] not in _OPCOES]
            chamada.return_value(None if metodo == "Event" else _V("(ai)", (erros,)))
            for item, evento, _, _ in eventos:
                if evento == "clicked" and item in (1, 2):
                    GLib.idle_add(self._abrir if item == 1 else self._sair)
                    break
            return
        try:
            resultado = self._menu(metodo, args)
        except KeyError:
            chamada.return_dbus_error("com.canonical.dbusmenu.Error.InvalidMenuitem", "Item desconhecido")
        else:
            chamada.return_value(resultado)

    def _menu(self, metodo, args):
        if metodo == "GetLayout":
            pai, profundidade, nomes = args
            filhos = []
            if pai == 0 and profundidade != 0:
                filhos = [_V("(ia{sv}av)", (i, _propriedades(i, nomes), [])) for i in (1, 2)]
            return _V("(u(ia{sv}av))", (self._revisao, (pai, _propriedades(pai, nomes), filhos)))
        if metodo == "GetGroupProperties":
            ids, nomes = args
            linhas = [(i, _propriedades(i, nomes)) for i in (ids or _OPCOES) if i in _OPCOES]
            return _V("(a(ia{sv}))", (linhas,))
        if metodo == "GetProperty":
            return _V("(v)", (_opcao(args[0])[args[1]],))
        if metodo == "AboutToShow":
            return _V("(b)", (False,))
        if metodo == "AboutToShowGroup":
            return _V("(aiai)", ([], [i for i in args[0] if i not in _OPCOES]))

    def fechar(self):
        self._tentativa += 1
        self._cancelar.cancel()
        if self._repetir:
            GLib.source_remove(self._repetir)
            self._repetir = 0
        if self._proxy:
            self._proxy.disconnect_by_func(self._novo_observador)
            self._proxy.disconnect_by_func(self._sinal)
            self._proxy = None
        for obj in self._objetos:
            self._bus.unregister_object(obj)
        self._objetos.clear()
        self.ativa = False
