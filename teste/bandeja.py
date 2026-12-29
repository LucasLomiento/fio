"""Exercita a bandeja do Fio com janelas reais, tela virtual e barramento D-Bus privado.

    python3 teste/bandeja.py [caso…]     # os dois motores ao mesmo tempo, ~1 min
"""
from __future__ import annotations

import datetime as dt
import json
import os
import queue
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import Mock

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ))


CASOS = ("bandeja", "desligada", "sem_painel", "recusada", "oculta", "oculta_sem_painel", "oculta_sem_slack")


def testar(casos):
    def um(motor, tela):
        for caso in casos:
            with tempfile.TemporaryDirectory(prefix="fio-bandeja-") as tmp:
                env = dict(os.environ, GDK_BACKEND="x11", FIO_JANELA=motor, FIO_SEM_PONTE="1",
                           FIO_SEM_BANDEJA="0", FIO_SEM_AVISO="1", FIO_IDIOMA="pt", FIO_AGENDA_FALSA="1",
                           FIO_APP_ID="io.writechoice.fio.bandeja.teste", XDG_DATA_HOME=tmp, XDG_CACHE_HOME=tmp,
                           XDG_CONFIG_HOME=tmp, XDG_RUNTIME_DIR=tmp, GIO_USE_VFS="local",
                           GSETTINGS_BACKEND="memory", GTK_A11Y="none")
                for chave in ("WAYLAND_DISPLAY", "FIO_TESTE_JS", "DBUS_SESSION_BUS_ADDRESS"):
                    env.pop(chave, None)
                p = subprocess.run(["xvfb-run", "-n", tela, "-s", "-screen 0 1440x900x24", "dbus-run-session", "--",
                                    sys.executable, __file__, "--privado", caso], cwd=RAIZ, env=env,
                                   text=True, capture_output=True, timeout=45)
                if p.returncode or "Traceback" in p.stderr:
                    print(f"FALHOU  {motor} · {caso}", p.stdout, p.stderr, file=sys.stderr)
                    return False
                print(f"ok   {motor} · {caso}", flush=True)
        return True
    with ThreadPoolExecutor() as dois:
        return all(list(dois.map(um, ("electron", "webkit"), ("191", "192"))))


if __name__ == "__main__" and sys.argv[1:2] != ["--privado"]:
    sys.exit(not testar(sys.argv[1:] or CASOS))

if __name__ != "__main__" or sys.argv[1] != "--privado" or os.getenv("FIO_APP_ID") != "io.writechoice.fio.bandeja.teste":
    raise SystemExit("Execute python3 teste/bandeja.py")

from gi.repository import Gio, GLib  # noqa: E402

from fio.app import FioApp  # noqa: E402
from fio.store import Store  # noqa: E402

NOME = "org.kde.StatusNotifierWatcher"
CAMINHO = "/StatusNotifierWatcher"
ITEM = "org.kde.StatusNotifierItem"
MENU = "com.canonical.dbusmenu"
OBSERVADOR = Gio.DBusNodeInfo.new_for_xml("""
<node>
  <interface name="org.kde.StatusNotifierWatcher">
    <method name="RegisterStatusNotifierItem"><arg type="s"/></method>
    <property name="IsStatusNotifierHostRegistered" type="b" access="read"/>
    <signal name="StatusNotifierHostRegistered"/>
    <signal name="StatusNotifierHostUnregistered"/>
  </interface>
</node>
""")


class Painel:
    def __init__(self):
        self.bus = Gio.DBusConnection.new_for_address_sync(
            os.environ["DBUS_SESSION_BUS_ADDRESS"],
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
            None, None)
        self.bus.register_object(CAMINHO, OBSERVADOR.interfaces[0], self.registrar, self.propriedade, None)
        self.dono = None
        self.aceitar = True
        self.tentativas = 0
        self.registros = 0
        self.host = True

    def iniciar(self):
        self.dono = Gio.bus_own_name_on_connection(self.bus, NOME, Gio.BusNameOwnerFlags.NONE, None, None)

    def parar(self):
        Gio.bus_unown_name(self.dono)
        self.dono = None

    def exibir(self, presente):
        self.host = presente
        sinal = "StatusNotifierHostRegistered" if presente else "StatusNotifierHostUnregistered"
        self.bus.emit_signal(None, CAMINHO, NOME, sinal, None)

    def registrar(self, bus, emissor, caminho, interface, metodo, parametros, pedido):
        self.tentativas += 1
        if not self.aceitar:
            pedido.return_dbus_error("org.kde.StatusNotifierWatcher.Recusado", "Rejeitado pelo teste")
            return
        self.destino = emissor
        self.item = parametros.unpack()[0]
        self.registros += 1
        pedido.return_value(None)

    def propriedade(self, *args):
        return GLib.Variant("b", self.host)

    def chamar(self, interface, metodo, parametros=None, caminho=None):
        return self.bus.call_sync(self.destino, caminho or self.item, interface, metodo, parametros, None,
                                  Gio.DBusCallFlags.NONE, 3000, None).unpack()

    def props(self):
        return self.chamar("org.freedesktop.DBus.Properties", "GetAll", GLib.Variant("(s)", (ITEM,)))[0]

    def clicar(self, item):
        p = GLib.Variant("(isvu)", (item, "clicked", GLib.Variant("i", 0), 0))
        self.chamar(MENU, "Event", p, self.props()["Menu"])


class Teste(FioApp):
    titulo = "Fio · Bandeja"
    aberturas = 0
    respostas = queue.Queue()
    ESPERA_BANDEJA, ESPERA_SLACK = 5000, 6000

    def _slack_no_ar(self):
        return caso.startswith("oculta")

    def _ligar_ponte(self):
        self.aberturas += 1
        super()._ligar_ponte()
        # Exercite os lembretes locais sem rede nem notificações na área de trabalho.
        self.bridge._garantir_agente = lambda: False
        self.bridge._notificar = Mock()

    def _mensagem(self, txt):
        msg = json.loads(txt)
        if msg.get("action") == "teste_bandeja":
            self.respostas.put(msg["resposta"])
        else:
            super()._mensagem(txt)

    def js(self, expressao):
        self._na_ui(self._rodar_js, "send({action:'teste_bandeja',resposta:(" + expressao + ")})")
        return self.respostas.get(timeout=5)

    def fechar_janela(self, *tamanho):
        # Use o evento de fechar do gerenciador de janelas. window.close()
        # no JavaScript do Electron pode ignorar o evento close da janela.
        from Xlib import X, display, protocol

        tela = display.Display()
        try:
            ate = time.monotonic() + 4
            janela = na_tela(tela, *tamanho)
            while not janela and time.monotonic() < ate:
                time.sleep(0.04)
                janela = na_tela(tela, *tamanho)
            assert janela, [(w.id, w.get_wm_name(), w.get_attributes().map_state)
                            for w in tela.screen().root.query_tree().children]
            evento = protocol.event.ClientMessage(window=janela, client_type=tela.intern_atom("WM_PROTOCOLS"),
                                                 data=(32, [tela.intern_atom("WM_DELETE_WINDOW"), X.CurrentTime, 0, 0, 0]))
            janela.send_event(evento)
            tela.sync()
        finally:
            tela.close()


def na_tela(tela=None, largura=720, altura=480):
    """A janela do Fio, se ela estiver à vista (ou outra, menor)."""
    from Xlib import X, display, error

    minha = tela or display.Display()
    try:
        for janela in minha.screen().root.query_tree().children:
            try:
                tamanho, estado = janela.get_geometry(), janela.get_attributes().map_state
            except (error.BadDrawable, error.BadWindow):   # uma janela passageira, que fechou no meio da lista
                continue
            if estado == X.IsViewable and tamanho.width >= largura and tamanho.height >= altura:
                return janela
    finally:
        if not tela:
            minha.close()


def aguardar(condicao, etapa):
    print("Verificando", etapa, flush=True)
    ate = time.monotonic() + 12
    while time.monotonic() < ate:
        if condicao():
            return
        time.sleep(0.04)
    raise AssertionError("Tempo esgotado em " + etapa)


def roteiro():
    aguardar(lambda: app._pronto, "abrir")
    assert bool(app.electron) == (os.environ["FIO_JANELA"] == "electron")
    filhos.append(app.electron.processo if app.electron else None)
    if caso.startswith("oculta"):
        # o Fio está dentro do Slack: a janela não aparece sozinha, mas conta as pendências para a barra de lá
        assert app._oculta and not na_tela()
        if caso == "oculta":
            app.store.data["slack_ok"] = True
            aguardar(lambda: app._manter, "registro com a janela oculta")
            assert painel.props()["ToolTip"][2] == "Fio em segundo plano"
            app.store.planejar({"action": "tarefa_salvar", "texto": "Vence hoje", "prazo": dt.date.today().isoformat()})
            app._na_ui(app._push)
            aguardar(lambda: "Vence hoje" in str(app.bridge._placar), "contar para o Slack sem nunca ter aberto")
            app.store.set_config({"idioma": "en"})   # trocado na tela de dentro do Slack
            app._na_ui(app._push)
            aguardar(lambda: "Open in Fio" in str(app.bridge._placar), "contar no idioma novo")
            time.sleep(4)
            assert app._oculta and not na_tela()
            escolhas = []   # a pasta de uma rotina, pedida na tela de dentro do Slack
            app._na_ui(app._escolher_pasta, "Escolha a pasta do projeto", "~", escolhas.append)
            aguardar(lambda: na_tela(None, 300, 200), "o seletor de pastas sem a janela")
            app.fechar_janela(300, 200)
            aguardar(lambda: escolhas == [None], "cancelar o seletor")
            assert app._oculta
            subprocess.run([sys.executable, "-m", "fio"], check=True, timeout=6)
        aguardar(lambda: not app._oculta and na_tela(), "a janela aparecer")
        assert app.js("document.querySelectorAll('#main .home').length===1")
        app._na_ui(app._sair)
        return
    if caso in ("sem_painel", "recusada"):
        if caso == "recusada":
            aguardar(lambda: painel.tentativas and app.bandeja._repetir, "registro recusado")
        assert not app.bandeja.ativa and not app._manter
        assert app.js("(selecionar('ajustes'), D.bandeja===false && !$('#aj-segundo_plano') && !!$('#aj-janela'))")
        app.fechar_janela()
        return
    aguardar(lambda: app._manter, "registro")
    assert painel.item == "/StatusNotifierItem"
    props = painel.props()
    assert props["Id"] == "fio" and props["Status"] == "Active" and props["IconName"] == "fio-symbolic"
    assert (Path(props["IconThemePath"]) / (props["IconName"] + ".svg")).is_file()
    assert not props["ItemIsMenu"]
    assert props["ToolTip"][2] == "Fio"
    args = GLib.Variant("(iias)", (0, -1, []))
    _, layout = painel.chamar(MENU, "GetLayout", args, props["Menu"])
    assert [f[1]["label"] for f in layout[2]] == ["Abrir o Fio", "Sair do Fio"]
    assert app.js("(selecionar('ajustes'), $('#aj-segundo_plano')?.getAttribute('aria-checked'))") == "true"
    if caso == "desligada":
        assert app.js("($('#aj-segundo_plano').click(), cfg().segundo_plano===false)")
        aguardar(lambda: not app._manter, "desligar em Ajustes")
        assert not Store().config()["segundo_plano"]
        app.fechar_janela()
        return

    assert app.js("(window.rascunhoDoTeste='ainda aqui', true)")
    app.fechar_janela()
    aguardar(lambda: app._oculta, "enviar para a bandeja")
    assert painel.props()["ToolTip"][2] == "Fio em segundo plano"
    prazo = (dt.datetime.now() + dt.timedelta(minutes=20)).isoformat(timespec="minutes")
    app.store.planejar({"action": "tarefa_salvar", "texto": "Chegou com a janela oculta", "prazo": prazo})
    app.store.planejar({"action": "tarefa_salvar", "texto": "Vence hoje", "prazo": dt.date.today().isoformat()})
    app.bridge.ciclo()
    app.bridge.ciclo()
    app.bridge._notificar.assert_called_once()
    assert app._oculta and "Chegou com a janela oculta" in app.bridge._notificar.call_args.args[1]
    # escondida, a janela não é desenhada, mas o placar do Slack continua contando
    aguardar(lambda: "Vence hoje" in str(app.bridge._placar), "contar para o Slack com a janela oculta")
    # o ✓ da lista do Slack vale com a janela escondida, e não a traz para a frente
    vence = next(i for g in app.bridge._placar["listas"] for i in g["itens"] if i["t"] == "Vence hoje")
    assert vence["ok"] == "Marcar como feita"
    app.bridge.pedido_do_slack({"acao": "feito", "tipo": "hoje", "k": vence["k"]})
    aguardar(lambda: vence["k"] in app.store.data["feitos"] and "Vence hoje" not in str(app.bridge._placar), "concluir pelo Slack")
    app.bridge.pedido_do_slack({"acao": "desfazer", "tipo": "hoje", "k": vence["k"]})
    aguardar(lambda: vence["k"] not in app.store.data["feitos"] and "Vence hoje" in str(app.bridge._placar), "desfazer pelo Slack")
    assert app._oculta
    painel.chamar(ITEM, "Activate", GLib.Variant("(ii)", (0, 0)))
    aguardar(lambda: not app._oculta, "clique esquerdo")
    assert app.js("window.rascunhoDoTeste==='ainda aqui' && UI.sel==='ajustes'")
    assert app.js("Object.values(D.pessoais).some(t=>t.texto==='Chegou com a janela oculta')")
    app.fechar_janela()
    aguardar(lambda: app._oculta, "ocultar de novo")
    painel.clicar(1)
    aguardar(lambda: not app._oculta, "abrir pelo menu")
    app.fechar_janela()
    aguardar(lambda: app._oculta, "ocultar antes de abrir o atalho")
    subprocess.run([sys.executable, "-m", "fio"], check=True, timeout=6)
    aguardar(lambda: not app._oculta, "abrir pelo atalho")
    assert app.aberturas == 1 and painel.registros == 1
    app.fechar_janela()
    aguardar(lambda: app._oculta, "ocultar antes da troca de painel")
    painel.exibir(False)
    aguardar(lambda: not app._manter, "saída do painel com observador ativo")
    painel.exibir(True)
    aguardar(lambda: app._manter and painel.registros == 2, "reconexão rápida")
    time.sleep(2.2)  # a verificação de recuperação não deve reabrir a janela
    assert app._oculta and app.aberturas == 1
    evento = (1, "clicked", GLib.Variant("i", 0), 0)
    args = GLib.Variant("(a(isvu))", ([evento],))
    assert painel.chamar(MENU, "EventGroup", args, props["Menu"]) == ([],)
    aguardar(lambda: not app._oculta, "abrir por evento em grupo")
    app.fechar_janela()
    aguardar(lambda: app._oculta, "ocultar antes de reiniciar painel")
    painel.parar()
    aguardar(lambda: not app._manter and not app._oculta, "recuperar janela sem bandeja")
    painel.iniciar()
    aguardar(lambda: app._manter and painel.registros == 3, "retorno do painel")
    app.fechar_janela()
    aguardar(lambda: app._oculta, "ocultar antes de sair")
    painel.clicar(2)


def executar():
    try:
        roteiro()
    except Exception:
        falhas.append(traceback.format_exc())
        app._na_ui(app._sair)


caso = sys.argv[2]
painel = Painel()
painel.aceitar = caso != "recusada"
if caso != "sem_painel":
    painel.iniciar()
app = Teste()
app.store.set_config({"boas_vindas": True})
falhas, filhos = [], []
thread = threading.Thread(target=executar, daemon=True)
thread.start()
app.run([])
thread.join(timeout=5)
assert not thread.is_alive(), "O Fio encerrou durante o teste"
assert not falhas, "\n".join(falhas)
if filhos[0]:
    assert filhos[0].wait(timeout=5) == 0
assert not app.bandeja.ativa and not app.bandeja._repetir and app.aberturas == 1
