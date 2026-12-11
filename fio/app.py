"""A janela do Fio: GTK4 + WebKit, sem barra de título, com a cara do Zed/Crew.
Roda a ponte numa thread e mostra o que ela guardou. Leve, nativo, nada de
Electron.
"""
from __future__ import annotations

import base64
import datetime as dt
import json
import os
import shutil
import subprocess
import tempfile
import threading
import time

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("WebKit", "6.0")
from gi.repository import GLib, Gtk, Gdk, WebKit  # noqa: E402

from . import calendario
from . import tema as tema_mod
from .cdp import CDP
from .chat import MAX_ARQUIVO, pasta_downloads
from .bridge import Bridge
from .store import Store

AQUI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UI = os.path.join(AQUI, "ui", "index.html")
LANCADOR_SLACK = os.path.join(AQUI, "bin", "fio-slack")
PORTA_SLACK = int(os.environ.get("FIO_SLACK_PORT", "9271"))
def _slack_flatpak() -> bool:
    """O Slack desta máquina é o do flatpak (sem o do sistema nem o snap)? Igual ao bin/fio-slack."""
    if os.path.exists("/usr/bin/slack") or os.path.exists("/snap/bin/slack"):
        return False
    return any(os.path.isdir(os.path.expanduser(d)) for d in
               ("/var/lib/flatpak/app/com.slack.Slack", "~/.local/share/flatpak/app/com.slack.Slack"))


# o perfil do Slack aberto pelo Fio (o mesmo que o bin/fio-slack escolhe)
PERFIL_SLACK = os.environ.get("FIO_SLACK_PERFIL") or os.path.expanduser(
    "~/.var/app/com.slack.Slack/config/Slack-fio" if _slack_flatpak() else "~/.config/Slack-fio")
PASTA_ENVIO = os.path.join(os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir(), "fio-envio")


def _bg(fn, *args):
    threading.Thread(target=fn, args=args, daemon=True).start()


class FioApp(Gtk.Application):
    def __init__(self):
        # FIO_APP_ID: o teste usa outro id para não cair no Fio que já está aberto (instância única)
        super().__init__(application_id=os.environ.get("FIO_APP_ID", "io.writechoice.fio"))
        self.store = Store()
        self.webview = None
        self.win = None
        self._checar_trava = threading.Lock()
        self._checar_ultimo = None
        self.bridge = None
        self._tema = tema_mod.carregar()
        self._pronto = False

    # ---- janela -------------------------------------------------------------
    def do_activate(self):
        if self.win:
            self.win.present()
            return
        self.win = Gtk.ApplicationWindow(application=self)
        self.win.set_title("Fio")
        _sz = os.environ.get("FIO_SIZE", "1280x820").split("x")
        self.win.set_default_size(int(_sz[0]), int(_sz[1]))
        self.win.set_decorated(False)

        ucm = WebKit.UserContentManager()
        ucm.register_script_message_handler("fio", None)
        ucm.connect("script-message-received", self._on_msg)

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

        # inicia a ponte (FIO_SEM_PONTE=1 só mostra o estado guardado — usado em teste)
        self.bridge = Bridge(self.store, on_change=self._agendar_push)
        self.bridge.emit = lambda nome, dados: GLib.idle_add(self._js, nome, dados)
        self.bridge.apresentar = lambda: GLib.idle_add(lambda: (self.win.present() if self.win else None) and False)
        if os.environ.get("FIO_SEM_PONTE") != "1":
            threading.Thread(target=self.bridge.rodar, daemon=True).start()

    # ---- mensagens da página ------------------------------------------------
    def _on_msg(self, ucm, value):
        try:
            txt = value.to_string()
            msg = json.loads(txt)
        except Exception:
            return
        a = msg.get("action")
        if a == "pronto":
            self._pronto = True
            self._push(com_tema=True)
            js = os.environ.get("FIO_TESTE_JS")  # só nos testes: abre uma tela específica para o print
            if js:
                GLib.timeout_add(900, lambda: (self.webview.evaluate_javascript(js, -1, None, None, None, None, None), False)[1])
        elif a == "refresh":
            threading.Thread(target=self._refresh_now, daemon=True).start()
        elif a == "copiar":
            self._copiar(msg.get("texto", ""))
        elif a == "abrir":
            self._abrir(msg.get("url", ""))
        elif a == "abrir_dm":
            if self.bridge:
                uid = msg.get("id", "")
                _bg(lambda: GLib.idle_add(self._resultado, self.bridge.abrir_dm(uid)))
        elif a == "abrir_slack":
            self._abrir_slack()
        elif a == "abrir_conversa":
            self._abrir_conversa(msg.get("channel"), msg.get("ts"), msg.get("thread_ts"), msg.get("url"))
        elif a == "estilo_aprender":
            if self.bridge:
                threading.Thread(target=self.bridge.aprender_estilo, daemon=True).start()
        elif a == "estilo_editar":
            if self.bridge:
                self.bridge.editar_estilo(msg.get("guia", ""))
                self._agendar_push()
        elif a == "estilo_esquecer":
            if self.bridge:
                self.bridge.esquecer_estilo()
        elif a == "recentes":
            if self.bridge:
                self.bridge.pedir_recentes()
        elif a == "lido":
            self.store.marcar_lido(msg.get("chave", ""))
        elif a == "rascunho":
            self.store.set_rascunho(msg.get("chave", ""), msg.get("texto"))
        elif a == "perguntar":
            if self.bridge:
                threading.Thread(target=self.bridge.perguntar,
                                 args=(msg.get("chave", ""), msg.get("texto", "")), daemon=True).start()
        elif a == "rascunhar":
            if self.bridge:
                threading.Thread(target=self.bridge.rascunhar, args=(msg.get("chave", ""),), daemon=True).start()
        elif a == "reescrever":
            if self.bridge:
                threading.Thread(target=self.bridge.reescrever,
                                 args=(msg.get("chave", ""), msg.get("instrucao", ""), msg.get("texto", "")),
                                 daemon=True).start()
        elif a == "enviar":
            if self.bridge:
                def _env(m=msg):
                    r = self.bridge.enviar(m.get("chave", ""), m.get("texto", ""), m.get("thread_ts"))
                    GLib.idle_add(self._resultado, {"acao": "enviar", "chave": m.get("chave"), **(r or {})})
                threading.Thread(target=_env, daemon=True).start()
        elif a == "seguir":
            ch = msg.get("channel")
            if ch:
                self._pedir_seguir(ch, msg.get("ts"), msg.get("thread_ts"), msg.get("name"), bool(msg.get("silencioso")))
        elif a == "parar":
            self.store.parar(msg.get("channel", ""))
            self._push()
        elif a == "dispensar":
            self.store.dispensar(msg.get("key", ""), desfazer=bool(msg.get("desfazer")), titulo=msg.get("titulo"))
            self._push()
        elif a == "visto":
            self.store.marcar_visto(msg.get("ts", ""))
            self._push()
        elif a == "adiar":
            ate = msg.get("ate")
            self.store.adiar(msg.get("key", ""), float(ate) if ate else None, msg.get("titulo", ""), int(msg.get("n") or 0))
            self._push()
        elif a == "rascunho_item":
            self.store.set_rascunho_item(msg.get("key", ""), msg.get("texto"))
        elif a == "rascunhar_item":
            if self.bridge:
                threading.Thread(target=self.bridge.rascunhar_item,
                                 args=(msg.get("key", ""), msg.get("instrucao"), msg.get("texto", "")),
                                 daemon=True).start()
        elif a == "enviar_item":
            if self.bridge:
                def _env_item(m=msg):
                    r = self.bridge.enviar_item(m.get("key", ""), m.get("texto", ""))
                    GLib.idle_add(self._resultado, {"acao": "enviar_item", "key": m.get("key"), **(r or {})})
                threading.Thread(target=_env_item, daemon=True).start()
        # ---- chat (qualquer conversa, ao vivo, sem Claude) ----
        elif a == "abrir_chat":
            if self.bridge and msg.get("channel"):
                _bg(self.bridge.abrir_chat, msg["channel"], msg.get("thread_ts"))
        elif a == "chat_vivo":
            if self.bridge:
                self.bridge.chat_vivo(msg.get("abertos") or [])
        elif a == "chat_antigas":
            if self.bridge and msg.get("channel"):
                _bg(self.bridge.chat_antigas, msg["channel"], msg.get("thread_ts"), msg.get("antes"))
        elif a == "imagens":
            if self.bridge:
                self.bridge.pedir_imagens(msg.get("itens") or [])
        elif a == "escrita":
            if self.bridge:
                _bg(self.bridge.dados_escrita)
        elif a == "enviar_chat":
            self._enviar_chat(msg)
        elif a in ("reagir", "editar_msg", "apagar_msg"):
            if self.bridge:
                def _msg(m=msg, a=a):
                    ch, ts, th = m.get("channel"), m.get("ts"), m.get("thread_ts")
                    if a == "reagir":
                        r = self.bridge.reagir(ch, ts, m.get("nome"), m.get("tirar"), th)
                    elif a == "editar_msg":
                        r = self.bridge.editar_msg(ch, ts, m.get("texto", ""), th)
                    else:
                        r = self.bridge.apagar_msg(ch, ts, th)
                    GLib.idle_add(self._resultado, {"acao": a, "ts": ts, **(r or {})})
                _bg(_msg)
        elif a == "marcar_lida":
            if self.bridge and msg.get("channel") and msg.get("ts"):
                _bg(self.bridge.marcar_lida, msg["channel"], msg["ts"])
        elif a == "baixar":
            if self.bridge:
                def _baixar(m=msg):
                    r = self.bridge.baixar(m.get("url"), m.get("nome") or "arquivo")
                    GLib.idle_add(self._resultado, {"acao": "baixar", **(r or {})})
                _bg(_baixar)
        elif a == "abrir_arquivo":
            self._abrir_baixado(msg.get("caminho", ""), msg.get("pasta"))
        elif a == "rascunhar_chat":
            if self.bridge and msg.get("channel"):
                _bg(self.bridge.rascunhar_chat, msg["channel"], msg.get("thread_ts"), msg.get("instrucao"),
                    msg.get("texto", ""))
        elif a == "rascunho_chat":
            from .chat import chave_chat
            if msg.get("channel"):
                self.store.set_rascunho_item(chave_chat(msg["channel"], msg.get("thread_ts")), msg.get("texto"))
        elif a == "resumir_chat":
            if self.bridge and msg.get("channel"):
                _bg(self.bridge.resumir_chat, msg["channel"], msg.get("thread_ts"))
        elif a == "analisar_agora":
            if self.bridge:
                self.bridge.analisar_agora(msg.get("chave", ""))
                self._agendar_push()
        # ---- preferências, favoritos, boas-vindas ----
        elif a == "config":
            mud = msg.get("mudancas") or {}
            self.store.set_config(mud)
            if mud.get("modo_lider") and self.bridge:
                self.bridge.pedir_equipe()
            self._push()
        # ---- caderno da conversa ----
        elif a == "reler_zero":
            if self.bridge and msg.get("chave"):
                self.bridge.reler_zero(msg["chave"])
                self._agendar_push()
        elif a == "reabrir_tarefa":
            if self.bridge and msg.get("chave") and msg.get("id") is not None:
                try:
                    self.bridge.reabrir_tarefa(msg["chave"], int(msg["id"]))
                except (TypeError, ValueError):
                    pass
                self._push()
        # ---- extras: busca, agendar, respostas prontas, cobrar ----
        elif a == "buscar":
            if self.bridge and (msg.get("q") or "").strip():
                _bg(self.bridge.buscar, msg["q"], int(msg.get("pagina") or 1))
        elif a == "agendar":
            if self.bridge:
                def _ag(m=msg):
                    r = self.bridge.agendar(m.get("channel"), m.get("thread_ts"), m.get("texto", ""),
                                            float(m.get("quando") or 0))
                    GLib.idle_add(self._resultado, {"acao": "agendar", "pedido": m.get("pedido"), **(r or {})})
                _bg(_ag)
        elif a == "agendadas":
            if self.bridge:
                _bg(self.bridge.agendadas)
        elif a == "desagendar":
            if self.bridge and msg.get("channel") and msg.get("id"):
                def _dz(m=msg):
                    r = self.bridge.desagendar(m["channel"], m["id"])
                    GLib.idle_add(self._resultado, {"acao": "desagendar", "id": m["id"], "channel": m["channel"],
                                                    **(r or {})})
                _bg(_dz)
        elif a == "cobrar":
            if self.bridge and msg.get("channel") and msg.get("ts") and msg.get("ate"):
                self.bridge.cobrar(msg["channel"], msg["ts"], msg.get("thread_ts"), float(msg["ate"]),
                                   msg.get("texto", ""), msg.get("onde", ""))
        elif a == "descobrar":
            if self.bridge and msg.get("key"):
                self.bridge.descobrar(msg["key"])
        elif a == "pronta_salvar":
            from .extras import nova_pronta
            if (msg.get("texto") or "").strip():
                item = nova_pronta(msg.get("titulo", ""), msg["texto"])
                if msg.get("id"):
                    item["id"] = msg["id"]
                self.store.pronta_salvar(item)
                self._push()
        elif a == "pronta_apagar":
            if msg.get("id"):
                self.store.pronta_apagar(msg["id"])
                self._push()
        # ---- modo líder ----
        elif a == "equipe_add":
            if msg.get("id") and self.store.equipe_add(msg["id"], msg.get("nome") or msg["id"], msg.get("avatar")):
                if self.bridge:
                    self.bridge.pedir_equipe(msg["id"])
                self._push()
        elif a == "equipe_remover":
            if msg.get("id"):
                self.store.equipe_remover(msg["id"])
                self._push()
        elif a == "resumo_pessoa":
            if self.bridge and msg.get("id"):
                _bg(self.bridge.resumo_pessoa, msg["id"])
        elif a == "favorito":
            if msg.get("id"):
                self.store.favoritar(msg["id"], bool(msg.get("sim")))
                self._push()
        elif a == "checar":
            _bg(lambda: GLib.idle_add(self._resultado, {"acao": "checar", **self._checar()}))
        elif a == "reabrir_slack":
            _bg(self._reabrir_slack)
        elif a == "entrar_claude":
            self._entrar_claude()
        elif a == "lembrar":
            self._lembrar(msg.get("texto", ""), msg.get("prazo"))

    # ---- chat: arquivos para mandar ------------------------------------------
    def _enviar_chat(self, m):
        pedido = m.get("pedido")
        def falha(erro):
            GLib.idle_add(self._resultado, {"acao": "enviar_chat", "pedido": pedido, "ok": False, "error": erro})
        if not self.bridge:
            return falha("o Fio está sem a ponte com o Slack")
        arquivos = []
        try:
            os.makedirs(PASTA_ENVIO, mode=0o700, exist_ok=True)
            for a in m.get("arquivos") or []:
                dados = base64.b64decode(a.get("b64") or "")
                if len(dados) > MAX_ARQUIVO:
                    return falha(f"{a.get('nome')} passa de 50 MB: mande pelo Slack")
                fd, caminho = tempfile.mkstemp(dir=PASTA_ENVIO)
                with os.fdopen(fd, "wb") as f:
                    f.write(dados)
                arquivos.append({"caminho": caminho, "nome": os.path.basename(a.get("nome") or "arquivo"),
                                 "mime": a.get("mime") or "application/octet-stream", "tamanho": len(dados)})
        except Exception as e:
            for a in arquivos:
                try:
                    os.remove(a["caminho"])
                except Exception:
                    pass
            return falha(f"não consegui preparar os arquivos ({e})")
        def _ir():
            r = self.bridge.enviar_chat(m.get("channel"), m.get("thread_ts"), m.get("texto", ""), arquivos)
            GLib.idle_add(self._resultado, {"acao": "enviar_chat", "pedido": pedido, **(r or {})})
        _bg(_ir)

    def _abrir_baixado(self, caminho, pasta=False):
        base = os.path.realpath(pasta_downloads())
        alvo = os.path.realpath(caminho or "")
        if not alvo.startswith(base + os.sep):   # só o que o Fio baixou para a pasta Downloads
            return
        self._abrir(os.path.dirname(alvo) if pasta else alvo)

    def _js(self, nome, dados):
        if self._pronto and self.webview:
            js = f"window.{nome} && window.{nome}(" + json.dumps(json.dumps(dados, ensure_ascii=False)) + ")"
            try:
                self.webview.evaluate_javascript(js, -1, None, None, None, None, None)
            except Exception:
                pass
        return False

    # ---- boas-vindas: o que já está pronto nesta máquina ---------------------
    def _checar(self) -> dict:
        """Estado do Claude e do Slack para as boas-vindas e os Ajustes. Uma conferência por vez e no máximo
        uma a cada 2 s (a tela pode pedir de novo enquanto a anterior roda)."""
        with self._checar_trava:
            agora = time.time()
            if self._checar_ultimo and agora - self._checar_ultimo[0] < 2:
                return dict(self._checar_ultimo[1])
            out = self._checar_()
            self._checar_ultimo = (time.time(), out)
            return dict(out)

    def _checar_(self) -> dict:
        out = {"claude": False, "claude_logado": False, "claude_plano": None,
               "slack": bool(shutil.which("slack") or os.path.exists("/usr/bin/slack")
                             or os.path.exists("/snap/bin/slack") or _slack_flatpak()),
               "slack_aberto": False, "slack_porta": False, "slack_logado": False,
               "nome": None, "time": None, "calendario": calendario.disponivel()}
        if shutil.which("claude"):
            out["claude"] = True
            try:
                env = {k: v for k, v in os.environ.items() if not k.startswith("CLAUDE_CODE") and k != "CLAUDECODE"}
                env.pop("CLAUDE_CONFIG_DIR", None)
                p = subprocess.run(["claude", "auth", "status"], capture_output=True, text=True, timeout=20, env=env)
                st = json.loads(p.stdout or "{}")
                out["claude_logado"] = bool(st.get("loggedIn"))
                out["claude_plano"] = st.get("subscriptionType")
            except Exception:
                pass
        try:
            out["slack_aberto"] = subprocess.run(["pgrep", "-x", "slack"], capture_output=True).returncode == 0
        except Exception:
            pass
        try:
            out["slack_porta"] = bool(CDP.targets(PORTA_SLACK))
        except Exception:
            pass
        me = self.store.data.get("me") or {}
        out["slack_logado"] = bool(self.store.data.get("slack_ok"))
        out["nome"], out["time"] = me.get("nomeCompleto"), me.get("teamName")
        return out

    def _reabrir_slack(self):
        """Clique em "Fechar e abrir pelo Fio": fecha o Slack aberto do jeito normal e abre pelo lançador."""
        try:
            p = subprocess.run(["pgrep", "-x", "slack"], capture_output=True, text=True)
            pids = [int(x) for x in p.stdout.split() if x.strip().isdigit()]
            for pid in pids:
                try:
                    with open(f"/proc/{pid}/cmdline", "rb") as f:
                        cmd = f.read().replace(b"\0", b" ").decode(errors="replace")
                except OSError:
                    continue
                if "--type=" in cmd or f"--user-data-dir={PERFIL_SLACK}" in cmd:
                    continue   # processos filhos e o Slack do Fio ficam
                os.kill(pid, 15)
            for _ in range(40):
                if subprocess.run(["pgrep", "-x", "slack"], capture_output=True).returncode != 0:
                    break
                time.sleep(0.25)
        except Exception:
            pass
        self._abrir_slack()

    def _entrar_claude(self):
        """Abre um terminal com o Claude Code, para fazer o login."""
        for t in (["xdg-terminal-exec"], ["x-terminal-emulator", "-e"], ["ptyxis", "--"], ["gnome-terminal", "--"],
                  ["konsole", "-e"], ["foot"], ["kitty"], ["alacritty", "-e"], ["ghostty", "-e"], ["xterm", "-e"]):
            if shutil.which(t[0]):
                try:
                    subprocess.Popen(t + ["claude"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    return
                except Exception:
                    continue

    # ---- ações --------------------------------------------------------------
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

    def _abrir(self, url):
        if not url:
            return
        try:
            subprocess.Popen(["xdg-open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except FileNotFoundError:
            try:
                from gi.repository import Gio
                uri = url if "://" in url else Gio.File.new_for_path(url).get_uri()
                Gio.AppInfo.launch_default_for_uri(uri, None)
            except Exception:
                pass

    def _abrir_conversa(self, channel, ts=None, thread_ts=None, url=None):
        """Abre a conversa no app do Slack (link slack://), não no navegador."""
        team = (self.store.data.get("me") or {}).get("teamId")
        if channel and team:
            link = f"slack://channel?team={team}&id={channel}"
            if ts:
                link += f"&message={ts}"
            if thread_ts and thread_ts != ts:
                link += f"&thread_ts={thread_ts}"
            try:
                subprocess.Popen([LANCADOR_SLACK, link], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return
            except Exception:
                pass
        self._abrir(url or "")

    def _resultado(self, r):
        if self._pronto and self.webview:
            js = "window.__resultado && window.__resultado(" + json.dumps(json.dumps(r, ensure_ascii=False)) + ")"
            try:
                self.webview.evaluate_javascript(js, -1, None, None, None, None, None)
            except Exception:
                pass
        return False

    def _abrir_slack(self):
        try:
            if os.path.exists(LANCADOR_SLACK):
                subprocess.Popen([LANCADOR_SLACK], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception:
            pass

    def _lembrar(self, texto, prazo):
        if not prazo:
            return
        try:
            if "T" in prazo:
                d, h = prazo.split("T"); h = h[:5]
            else:
                d, h = prazo, "09:00"
            subprocess.Popen(["lembrete", "add", d, h, texto],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception:
            pass

    def _pedir_seguir(self, channel, ts=None, thread_ts=None, nome=None, silencioso=False):
        # a ponte descobre se é thread, dá nome e analisa no próximo ciclo (adiantado)
        if self.bridge and os.environ.get("FIO_SEM_PONTE") != "1":
            self.bridge.pedir_seguir(channel, ts=ts, thread_ts=thread_ts, silencioso=silencioso)
        else:
            self.store.seguir(channel, nome or channel, thread_ts=thread_ts)
            GLib.idle_add(self._push)

    def _refresh_now(self):
        if self.bridge:
            self.bridge.pedir_pendencias()

    # ---- empurrar dados para a página ---------------------------------------
    def _agendar_push(self):
        # junta várias mudanças seguidas num só envio
        if not getattr(self, "_push_marcado", False):
            self._push_marcado = True
            GLib.timeout_add(120, self._push_agendado)

    def _push_agendado(self):
        self._push_marcado = False
        self._push()
        return False

    def _push(self, com_tema=False):
        if not self._pronto or not self.webview:
            return False
        data = self.store.snapshot()
        data["teamName"] = (self.store.data.get("me") or {}).get("teamName")
        data["ocupado"] = dict(self.bridge.ocupado) if self.bridge else {}
        data["estilo"] = self.store.get_estilo()
        data["agora"] = __import__("time").time()
        data["tem_lembrete"] = bool(shutil.which("lembrete"))   # o "lembrar" das tarefas usa o lembrete da barra
        if com_tema:
            data["theme"] = self._tema
        payload = json.dumps(data, ensure_ascii=False)
        js = "window.__render(" + json.dumps(payload) + ")"
        try:
            self.webview.evaluate_javascript(js, -1, None, None, None, None, None)
        except Exception:
            pass
        return False


def main():
    app = FioApp()
    app.run(None)


if __name__ == "__main__":
    main()
