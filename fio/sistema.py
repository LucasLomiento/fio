"""O que muda entre o Linux e o Windows: pastas, área de transferência, abrir links e arquivos, avisos,
o `claude` e o Slack aberto com a porta do Fio. O resto do Fio é igual nos dois."""
from __future__ import annotations

import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

WINDOWS = sys.platform == "win32"
# no Windows, todo programa chamado pelo Fio (claude, PowerShell…) abriria uma janela preta piscando
SEM_JANELA = {"creationflags": 0x08000000} if WINDOWS else {}   # CREATE_NO_WINDOW
AUMID = "WriteChoice.Fio"   # o nome do Fio para o Windows (barra de tarefas, avisos); o instalador registra
AQUI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def pasta_dados() -> str:
    """Onde o Fio guarda o estado (XDG_DATA_HOME vale nos dois, é o que os testes usam)."""
    if os.environ.get("XDG_DATA_HOME"):
        return os.path.join(os.environ["XDG_DATA_HOME"], "fio")
    if WINDOWS:
        return os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~\\AppData\\Local"), "Fio")
    return os.path.expanduser("~/.local/share/fio")


# Código de saída reconhecido apenas pelo lançador de teste local no Linux.
REINICIAR_PREVIA = 42


def previa_temporaria() -> bool:
    return (not WINDOWS and os.getenv("FIO_PREVIA_TEMPORARIA") == "1"
            and os.getenv("FIO_APP_ID") == "io.writechoice.fio.previa")


def pasta_temporaria() -> str:
    return os.environ.get("XDG_RUNTIME_DIR") or tempfile.gettempdir()


def trocar_arquivo(origem: str, destino: str) -> None:
    """os.replace. No Windows, um antivírus ou o indexador lendo um dos dois por um instante faz a troca
    falhar (PermissionError): tenta de novo por até ~1 s antes de desistir."""
    for tentativa in range(10):
        try:
            os.replace(origem, destino)
            return
        except PermissionError:
            if not WINDOWS or tentativa == 9:
                raise
            time.sleep(0.05 + 0.005 * tentativa)


# 127.0.0.1 direto: o urllib do Windows manda até o endereço local pelo proxy do sistema
SEM_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))


# ---- o claude -------------------------------------------------------------------------------------
def claude_cmd() -> list[str]:
    """Como chamar o Claude Code. FIO_CLAUDE aponta para outro (os testes usam o Claude de mentira).

    No Windows, o claude.exe do instalador oficial. O do npm é um claude.cmd, e chamar um .cmd passa os argumentos
    pelo cmd.exe, que estraga aspas, & | e % (e o texto das conversas vai como argumento): o Fio acha o programa
    que o .cmd chama e roda direto. Hoje o pacote do npm traz um claude.exe (node_modules/@anthropic-ai/
    claude-code/bin/claude.exe); os antigos, um cli.js para o node."""
    fixo = os.environ.get("FIO_CLAUDE")
    if fixo and os.path.isfile(fixo):
        return _sem_cmd(fixo)
    p = shutil.which("claude")
    if WINDOWS:
        if not p:
            for c in (os.path.join(os.path.expanduser("~"), ".local", "bin", "claude.exe"),
                      os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "claude", "claude.exe"),
                      os.path.join(os.environ.get("APPDATA", ""), "npm", "claude.cmd")):
                if os.path.isfile(c):
                    p = c
                    break
        if p:
            return _sem_cmd(p)
    return [p or _claude_do_login() or "claude"]


_claude_login: str | None = None   # o claude que só o shell de login achou
_claude_perguntou = False


def _claude_do_login(de_novo: bool = False) -> str | None:
    """O claude que só o shell de login acha: aberto pelo menu, o PATH do Fio pode não ter a pasta dele (npm com
    outro prefixo, nvm). Pergunta uma vez (de novo só na conferência das boas-vindas e dos Ajustes), guarda o
    caminho e põe a pasta no PATH do Fio: todo uso é o mesmo programa, e o claude do npm acha o node ao lado."""
    global _claude_login, _claude_perguntou
    if WINDOWS:
        return None   # o bash do WSL piscaria um console e o caminho dele nunca vale no Windows
    if _claude_login and os.access(_claude_login, os.X_OK):
        return _claude_login
    if _claude_perguntou and not de_novo:
        return None
    _claude_perguntou = True
    try:
        saida = subprocess.run(["bash", "-lc", "command -v claude"], capture_output=True, encoding="utf-8",
                               errors="replace", stdin=subprocess.DEVNULL, timeout=10).stdout
    except Exception:
        return None
    linhas = saida.strip().splitlines()
    caminho = linhas[-1].strip() if linhas else ""
    # o command -v também devolve o nome de um alias ou de uma função: só vale um programa de verdade
    if not (os.path.isabs(caminho) and os.path.isfile(caminho) and os.access(caminho, os.X_OK)):
        return None
    _claude_login = caminho
    pasta = os.path.dirname(caminho)
    if pasta not in os.environ.get("PATH", "").split(os.pathsep):
        os.environ["PATH"] = os.environ.get("PATH", "") + os.pathsep + pasta
    return caminho


def _sem_cmd(caminho: str) -> list[str]:
    ext = os.path.splitext(caminho)[1].lower()
    if ext in (".cmd", ".bat"):
        return _alvo_do_cmd(caminho) or [caminho]
    if ext in (".js", ".cjs", ".mjs"):
        return [shutil.which("node") or "node", caminho]
    if ext in ("", ".py") and _script_python(caminho):
        # o Claude de mentira dos testes (um script com #!); no Fio.exe, sys.executable é o próprio Fio
        py = (shutil.which("python") or shutil.which("py")) if getattr(sys, "frozen", False) else sys.executable
        return [py or "python", caminho]
    return [caminho]


def _script_python(caminho: str) -> bool:
    if caminho.lower().endswith(".py"):
        return True
    try:
        with open(caminho, "rb") as f:
            linha = f.readline(200)
        return linha.startswith(b"#!") and b"python" in linha
    except OSError:
        return False


def _alvo_do_cmd(caminho: str) -> list[str] | None:
    """O programa que o .cmd do npm chama: "%dp0%/node_modules/.../claude.exe" (ou .../cli.js, com o node)."""
    try:
        with open(caminho, encoding="utf-8", errors="replace") as f:
            txt = f.read()
    except OSError:
        return None
    pasta = os.path.dirname(os.path.abspath(caminho))
    alvos = [os.path.normpath(os.path.join(pasta, m.group(1).lstrip("\\")))
             for m in re.finditer(r'"%(?:~)?dp0%?\\?([^"%]+)"', txt, re.I)]
    for a in alvos:
        if a.lower().endswith(".exe") and os.path.basename(a).lower() != "node.exe" and os.path.isfile(a):
            return [a]
    for a in alvos:
        if a.lower().endswith((".js", ".cjs", ".mjs")) and os.path.isfile(a):
            node = os.path.join(pasta, "node.exe")
            return [node if os.path.isfile(node) else (shutil.which("node") or "node"), a]
    # um pacote do npm com o layout de sempre, mesmo que o .cmd mude de formato
    base = os.path.join(pasta, "node_modules", "@anthropic-ai", "claude-code")
    for exe in (os.path.join(base, "bin", "claude.exe"),):
        if os.path.isfile(exe):
            return [exe]
    cli = os.path.join(base, "cli.js")
    if os.path.isfile(cli) and shutil.which("node"):
        return [shutil.which("node"), cli]
    return None


def tem_claude() -> bool:
    if WINDOWS:
        c = claude_cmd()[0]
        return os.path.isfile(c) or bool(shutil.which(c))
    # aberto pelo menu, o PATH pode não ter a pasta do claude: pergunta ao shell de login
    return bool(shutil.which("claude") or _claude_do_login(de_novo=True))


INSTALAR_CLAUDE = ("irm https://claude.ai/install.ps1 | iex" if WINDOWS   # os comandos da página oficial de instalação
                   else "curl -fsSL https://claude.ai/install.sh | bash")


def instalar_claude() -> bool:
    """Clique em "Instalar o Claude Code": o instalador oficial num terminal à vista e, ao terminar, o login."""
    try:
        if WINDOWS:
            # sem aspas duplas: o PowerShell perde as de dentro do -Command. O instalador roda num processo à parte,
            # porque sai com exit quando falha e a janela fecharia com o erro
            from .idioma import T
            aviso = T("Instalando o Claude Code. Pode levar alguns minutos, sem mostrar o andamento.").replace("'", "''")
            linha = (f"Write-Host '{aviso}'; powershell -NoProfile -Command '{INSTALAR_CLAUDE}'; "
                     "$c = Join-Path $env:USERPROFILE '.local\\bin\\claude.exe'; if (Test-Path $c) { & $c auth login }")
            subprocess.Popen(["powershell.exe", "-NoProfile", "-NoExit", "-Command", linha],
                             cwd=os.path.expanduser("~"), creationflags=0x00000010)   # CREATE_NEW_CONSOLE
            return True
        return _no_terminal(["bash", "-c", INSTALAR_CLAUDE + '; c="$HOME/.local/bin/claude"; [ -x "$c" ] && "$c" auth login; exec bash'])
    except Exception:
        return False


def _no_terminal(comando: list[str]) -> bool:
    for t in (["xdg-terminal-exec"], ["x-terminal-emulator", "-e"], ["ptyxis", "--"], ["gnome-terminal", "--"],
              ["konsole", "-e"], ["foot"], ["kitty"], ["alacritty", "-e"], ["ghostty", "-e"], ["xterm", "-e"]):
        if shutil.which(t[0]):
            try:
                subprocess.Popen(t + comando, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return True
            except Exception:
                continue
    return False


def abrir_terminal_claude() -> bool:
    """Abre um terminal no login do Claude Code: ele abre o navegador, sem as perguntas da primeira vez do programa."""
    if WINDOWS:
        # A linha vai montada à mão: o cmd tira as aspas de um caminho com @ ou com mais de um par de aspas (o
        # claude do npm em C:\Users\João Silva\…\@anthropic-ai\…) e tentaria rodar C:\Users\João. Com /s, ele só
        # tira a primeira e a última aspa da linha, e cada caminho fica entre as suas.
        try:
            linha = " ".join(f'"{a}"' for a in claude_cmd()) + " auth login"
            subprocess.Popen(f'cmd.exe /s /k "{linha}"', creationflags=0x00000010)   # CREATE_NEW_CONSOLE
            return True
        except Exception:
            return False
    return _no_terminal(claude_cmd() + ["auth", "login"])


# ---- área de transferência e abrir ----------------------------------------------------------------
def copiar_windows(texto: str) -> bool:
    import ctypes
    from ctypes import wintypes
    u32, k32 = ctypes.windll.user32, ctypes.windll.kernel32
    k32.GlobalAlloc.restype = wintypes.HGLOBAL
    k32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
    k32.GlobalLock.restype = ctypes.c_void_p
    k32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    k32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    u32.OpenClipboard.argtypes = [wintypes.HWND]
    u32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
    u32.SetClipboardData.restype = wintypes.HANDLE
    dados = texto.encode("utf-16-le") + b"\0\0"
    for _ in range(20):
        if u32.OpenClipboard(None):
            break
        time.sleep(0.05)
    else:
        return False
    try:
        u32.EmptyClipboard()
        h = k32.GlobalAlloc(0x0002, len(dados))   # GMEM_MOVEABLE
        p = k32.GlobalLock(h)
        ctypes.memmove(p, dados, len(dados))
        k32.GlobalUnlock(h)
        return bool(u32.SetClipboardData(13, h))  # CF_UNICODETEXT
    finally:
        u32.CloseClipboard()


def soltar(cmd: list) -> None:
    """Abre um programa e segue. Alguém precisa esperar o fim dele: sem isso sobra um processo morto com o nome dele na
    lista do sistema, e um "slack" desses passava por um Slack aberto."""
    p = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    threading.Thread(target=p.wait, daemon=True).start()


def abrir(alvo: str) -> None:
    """Abre um link ou arquivo no programa padrão do sistema."""
    # só links da web e arquivos que existem: o os.startfile executa o que receber, o xdg-open abre qualquer
    # esquema (file:, vscode:, steam:…), e um "link" vindo de uma mensagem não pode virar um programa rodando
    if not alvo or not (alvo.lower().startswith(("http://", "https://", "mailto:", "slack://"))
                        or (os.path.isabs(alvo) and os.path.exists(alvo))):
        return
    if WINDOWS:
        try:
            os.startfile(alvo)   # noqa: S606
        except Exception:
            pass
        return
    try:
        soltar(["xdg-open", alvo])
    except FileNotFoundError:
        try:
            from gi.repository import Gio
            uri = alvo if "://" in alvo else Gio.File.new_for_path(alvo).get_uri()
            Gio.AppInfo.launch_default_for_uri(uri, None)
        except Exception:
            pass


def mostrar_na_pasta(caminho: str) -> None:
    """Abre a pasta do arquivo; no Windows, com o arquivo já selecionado no Explorador."""
    if WINDOWS and os.path.exists(caminho):
        try:
            subprocess.Popen(["explorer", "/select,", os.path.normpath(caminho)])
            return
        except Exception:
            pass
    abrir(os.path.dirname(caminho))


# o que roda ou instala algo ao abrir: vindo do Slack, só aparece na pasta (um clique no Fio não roda programa)
_EXECUTAVEIS = {".exe", ".com", ".scr", ".pif", ".bat", ".cmd", ".ps1", ".psm1", ".vbs", ".vbe", ".js", ".jse",
                ".wsf", ".wsh", ".hta", ".lnk", ".url", ".msi", ".msp", ".msix", ".msixbundle", ".appx",
                ".appxbundle", ".appinstaller", ".application", ".cpl", ".reg", ".inf", ".scf", ".chm", ".jar",
                ".jnlp", ".iso", ".img", ".vhd", ".vhdx", ".settingcontent-ms", ".library-ms", ".search-ms",
                ".appref-ms", ".msc", ".diagcab", ".msu", ".wsb", ".psc1", ".xll", ".mde", ".accde", ".ade", ".adp",
                ".theme", ".themepack", ".pyz", ".pyzw",
                ".desktop", ".sh", ".run", ".appimage", ".py", ".pyw", ".pl", ".deb", ".rpm", ".flatpakref",
                ".flatpak", ".snap"}


def abrir_baixado(caminho: str) -> None:
    """Abre um arquivo que o Fio baixou do Slack. Programa, script ou atalho só aparece na pasta."""
    marcar_da_internet(caminho)
    # o Windows ignora pontos e espaços no fim do nome ("x.exe." abre o x.exe)
    if os.path.splitext(caminho.rstrip(". "))[1].lower() in _EXECUTAVEIS:
        mostrar_na_pasta(caminho)
    else:
        abrir(caminho)


def marcar_da_internet(caminho: str) -> None:
    """No Windows, a marca de arquivo baixado da internet (a mesma que o navegador e o app do Slack põem): ao
    abrir um programa ou um documento com macro, o Windows avisa antes. No Linux não há marca."""
    if not WINDOWS:
        return
    try:
        with open(caminho + ":Zone.Identifier", "w", encoding="ascii", newline="\r\n") as f:
            f.write("[ZoneTransfer]\nZoneId=3\nHostUrl=about:internet\n")
    except OSError:
        pass   # disco sem esse recurso (FAT, alguns de rede): fica sem a marca


def _downloads_windows() -> str | None:
    """A pasta Downloads de verdade (a pessoa pode ter mudado de lugar: outro disco, o OneDrive)."""
    try:
        import ctypes
        import uuid
        from ctypes import wintypes

        class GUID(ctypes.Structure):
            _fields_ = [("Data1", wintypes.DWORD), ("Data2", wintypes.WORD), ("Data3", wintypes.WORD),
                        ("Data4", ctypes.c_ubyte * 8)]

        u = uuid.UUID("{374DE290-123F-4565-9164-39C4925E467B}")   # FOLDERID_Downloads
        g = GUID(u.fields[0], u.fields[1], u.fields[2], (ctypes.c_ubyte * 8)(*u.bytes[8:]))
        ptr = ctypes.c_wchar_p()
        if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(g), 0, None, ctypes.byref(ptr)) != 0:
            return None
        try:
            return ptr.value
        finally:
            ctypes.windll.ole32.CoTaskMemFree(ptr)
    except Exception:
        return None


def pasta_downloads() -> str:
    if WINDOWS:
        p = _downloads_windows() or os.path.join(os.path.expanduser("~"), "Downloads")
    else:
        p = ""
        try:
            out = subprocess.run(["xdg-user-dir", "DOWNLOAD"], capture_output=True, text=True, timeout=3).stdout.strip()
            if out and os.path.isdir(out) and out != os.path.expanduser("~"):
                p = out
        except Exception:
            pass
        p = p or os.path.expanduser("~/Downloads")
    os.makedirs(p, exist_ok=True)
    return p


# ---- a moldura da janela (Linux) ------------------------------------------------------------------
# Nos compositores que arrumam as janelas sozinhos (lado a lado), o Fio fica sem moldura. Nos outros (GNOME, KDE…),
# sem ela não dá para mover, mudar o tamanho nem fechar a janela com o mouse. FIO_MOLDURA=0 ou 1 força.
_LADO_A_LADO = ("hyprland", "sway", "niri", "i3", "river", "bspwm", "dwm", "qtile", "awesome", "xmonad")


def moldura() -> bool:
    forcar = os.environ.get("FIO_MOLDURA")
    if forcar in ("0", "1"):
        return forcar == "1"
    if any(os.environ.get(v) for v in ("HYPRLAND_INSTANCE_SIGNATURE", "SWAYSOCK", "NIRI_SOCKET")):
        return False
    sessao = " ".join(os.environ.get(v, "") for v in ("XDG_CURRENT_DESKTOP", "XDG_SESSION_DESKTOP", "DESKTOP_SESSION"))
    return not any(nome in sessao.lower() for nome in _LADO_A_LADO)


# ---- avisos (só de tarefas) -----------------------------------------------------------------------
_TOAST = r"""
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$t = [Security.SecurityElement]::Escape($env:FIO_AVISO_T); $c = [Security.SecurityElement]::Escape($env:FIO_AVISO_C)
$x = New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$t</text><text>$c</text></binding></visual></toast>")
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($env:FIO_AVISO_APP).Show([Windows.UI.Notifications.ToastNotification]::new($x))
"""


def aviso_windows(titulo: str, corpo: str) -> None:
    env = dict(os.environ, FIO_AVISO_T=titulo, FIO_AVISO_C=corpo, FIO_AVISO_APP=AUMID)
    try:
        subprocess.Popen(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", _TOAST], env=env,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **SEM_JANELA)
    except Exception:
        pass


# ---- o Slack com a porta do Fio (Windows) ---------------------------------------------------------
# No Linux é o bin/fio-slack. Aqui o mesmo, em Python: o Slack 4.53+ só aceita a porta de depuração com
# um perfil fora do padrão, então o Slack aberto pelo Fio usa %APPDATA%\Slack-fio, copiado uma vez do
# perfil normal (sem caches) para você continuar logado. Nada dentro do Slack é alterado.
_SEM_CACHE = ("Cache", "Code Cache", "GPUCache", "GPUPersistentCache", "DawnGraphiteCache", "DawnWebGPUCache",
              "Service Worker", "logs", "Crashpad", "Singleton*", "lockfile")


def _versao(caminho: str) -> tuple:
    m = re.search(r"app-([\d.]+)", caminho)
    return tuple(int(x) for x in m.group(1).split(".") if x.isdigit()) if m else ()


def slack_exe() -> str | None:
    """O slack.exe instalado: por usuário (%LOCALAPPDATA%\\slack\\app-x.y.z), para a máquina (Program Files)
    ou o do pacote MSIX (Microsoft Store / msix do site), pelo atalho de execução."""
    if os.environ.get("FIO_SLACK_BIN"):
        return os.environ["FIO_SLACK_BIN"]
    loc = os.environ.get("LOCALAPPDATA", "")
    apps = sorted(glob.glob(os.path.join(loc, "slack", "app-*", "slack.exe")), key=_versao)
    if apps:
        return apps[-1]
    for base in (os.environ.get("ProgramFiles", r"C:\Program Files"), os.environ.get("ProgramFiles(x86)", "")):
        p = os.path.join(base, "Slack", "slack.exe")
        if base and os.path.isfile(p):
            return p
    alias = os.path.join(loc, "Microsoft", "WindowsApps", "slack.exe")
    if os.path.exists(alias):
        return alias
    return None


def _msix(exe: str) -> bool:
    return "WindowsApps" in (exe or "")


def perfil_slack_windows() -> tuple[str, str]:
    """(perfil normal, perfil do Fio). O Slack da loja guarda o perfil dentro do pacote."""
    if os.environ.get("FIO_SLACK_PERFIL"):
        return "", os.environ["FIO_SLACK_PERFIL"]
    roaming = os.environ.get("APPDATA") or os.path.expanduser("~\\AppData\\Roaming")
    original = os.path.join(roaming, "Slack")
    if not os.path.isdir(original):
        for p in glob.glob(os.path.join(os.environ.get("LOCALAPPDATA", ""), "Packages",
                                        "com.tinyspeck.slackdesktop_*", "LocalCache", "Roaming", "Slack")):
            original = p
            break
    return original, os.path.join(roaming, "Slack-fio")


def _sessao_windows() -> int | None:
    """A sessão do Windows em que o Fio roda (outra conta aberta no mesmo computador tem outra sessão)."""
    try:
        import ctypes
        sessao = ctypes.c_ulong()
        if ctypes.windll.kernel32.ProcessIdToSessionId(os.getpid(), ctypes.byref(sessao)):
            return sessao.value
    except Exception:
        pass
    return None


def processos_slack() -> list[tuple[int, str]]:
    """[(pid, linha de comando)] de todo slack.exe aberto nesta sessão (o de outra conta não conta)."""
    return [(pid, cmd) for pid, _, cmd in _processos_slack()]


def _processos_slack() -> list[tuple[int, int, str]]:
    """O mesmo, com quem abriu cada um: [(pid, pid de quem abriu, linha de comando)]."""
    sessao = _sessao_windows()
    filtro = "Name='slack.exe'" + (f" AND SessionId={sessao}" if sessao is not None else "")
    ps = ("[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter \"" + filtro + "\""
          " | ForEach-Object { \"$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.CommandLine)\" }")
    try:
        out = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", ps], capture_output=True,
                             encoding="utf-8", errors="replace", timeout=20, **SEM_JANELA).stdout
    except Exception:
        return []
    r = []
    for linha in out.splitlines():
        pid, pai, cmd = (linha.split("\t", 2) + ["", ""])[:3]
        if pid.strip().isdigit():
            r.append((int(pid), int(pai) if pai.strip().isdigit() else 0, cmd))
    return r


def _linha_de_comando(pid: str) -> str:
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as f:
            return f.read().replace(b"\0", b" ").decode(errors="replace").strip()
    except OSError:
        return ""


def slack_aberto() -> bool:
    """Um Slack aberto por esta conta (o de outra pessoa logada no mesmo computador não conta)."""
    if not WINDOWS:
        try:
            pids = subprocess.run(["pgrep", "-u", str(os.getuid()), "-x", "slack"], capture_output=True, text=True).stdout.split()
        except Exception:
            return False
        return any(_linha_de_comando(p) for p in pids)   # a de um processo que já terminou é vazia
    sessao = _sessao_windows()
    filtros = ["/FI", "IMAGENAME eq slack.exe"] + (["/FI", f"SESSION eq {sessao}"] if sessao is not None else [])
    try:
        out = subprocess.run(["tasklist", *filtros, "/FO", "CSV", "/NH"], capture_output=True,
                             encoding="utf-8", errors="replace", timeout=10, **SEM_JANELA).stdout
        return "slack.exe" in out.lower()
    except Exception:
        return False


def _porta_viva(porta: int) -> bool:
    try:
        with SEM_PROXY.open(f"http://127.0.0.1:{porta}/json/version", timeout=2) as r:
            return r.status == 200
    except Exception:
        return False


def _log_slack(texto: str) -> None:
    try:
        os.makedirs(pasta_dados(), exist_ok=True)
        with open(os.path.join(pasta_dados(), "slack.log"), "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + texto + "\n")
    except Exception:
        pass


def _soltar(cmd: list[str]) -> subprocess.Popen:
    # o Slack não pode morrer junto com o Fio: processo separado, sem console
    return subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL,
                            close_fds=True, creationflags=0x00000008 | 0x00000200 | 0x08000000)


def abrir_slack_windows(porta: int, link: str | None = None) -> bool:
    """Abre o Slack com a porta (ou repassa o link para o Slack do Fio já aberto). False: não achei o Slack."""
    exe = slack_exe()
    if not exe:
        _log_slack("não achei o Slack instalado")
        return False
    original, perfil = perfil_slack_windows()
    extra = [link] if link else []
    if _porta_viva(porta) or any(f"--user-data-dir={perfil}".lower() in c.lower() for _, c in processos_slack()):
        _soltar([exe, f"--user-data-dir={perfil}"] + extra)
        return True
    if slack_aberto():
        # há um Slack aberto sem a porta: não derruba o Slack sozinho (a janela do Fio tem o botão)
        _log_slack("Slack já aberto sem a porta do Fio; abrindo o normal")
        _soltar([exe] + extra)
        return True
    if not os.path.isdir(perfil):
        tmp = perfil + ".tmp"
        shutil.rmtree(tmp, ignore_errors=True)
        try:
            if original and os.path.isdir(original):
                try:
                    shutil.copytree(original, tmp, ignore=shutil.ignore_patterns(*_SEM_CACHE))
                except shutil.Error:
                    pass   # arquivo preso por outro programa: o resto basta para continuar logado
            else:
                os.makedirs(tmp, exist_ok=True)
            os.replace(tmp, perfil)
        except Exception as e:
            _log_slack(f"não consegui criar o perfil do Fio ({e})")
            shutil.rmtree(tmp, ignore_errors=True)
    if os.path.isdir(perfil):
        p = _soltar([exe, f"--remote-debugging-port={porta}", f"--user-data-dir={perfil}"] + extra)
        for _ in range(6):
            time.sleep(0.5)
            if p.poll() is not None:
                break
        if p.poll() is None or _porta_viva(porta):
            return True
        _log_slack("o Slack não aceitou a porta do Fio; abrindo o normal")
    _soltar([exe] + extra)
    return True


def _tem_conta(perfil: str) -> bool:
    """Há alguma conta do Slack neste perfil? (só se há; nunca qual)"""
    try:
        with open(os.path.join(perfil, "storage", "root-state.json"), encoding="utf-8") as f:
            return bool(json.load(f).get("workspaces"))
    except (OSError, ValueError, AttributeError):
        return False


def slack_do_fio_com_conta() -> bool:
    """O Slack aberto pelo Fio vem com a conta? (Sem o perfil dele ainda, vem: é uma cópia do normal.)"""
    perfil = perfil_slack_windows()[1]
    return not os.path.isdir(perfil) or _tem_conta(perfil)


def slack_em_chamada() -> bool:
    """O Slack está usando o microfone agora? O Windows anota por programa, e LastUsedTimeStop zerado é "em uso"."""
    try:
        import winreg as w
    except ImportError:
        return False
    raiz = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone"
    for base in (raiz, raiz + r"\NonPackaged"):   # o da Microsoft Store e o do site
        try:
            with w.OpenKey(w.HKEY_CURRENT_USER, base) as k:
                for nome in [w.EnumKey(k, i) for i in range(w.QueryInfoKey(k)[0])]:
                    if not (nome.lower().endswith("#slack.exe") or "slackdesktop" in nome.lower()):
                        continue
                    try:
                        with w.OpenKey(k, nome) as s:
                            if w.QueryValueEx(s, "LastUsedTimeStart")[0] and not w.QueryValueEx(s, "LastUsedTimeStop")[0]:
                                return True
                    except OSError:
                        continue   # nunca usou o microfone
        except OSError:
            continue
    return False


_conta_vista: dict[str, float] = {}


def login_no_slack_normal() -> str:
    """O login do Slack passa pelo navegador e volta por um link slack://, que o Windows entrega ao Slack normal: a
    conta entra lá, e o Slack do Fio continua sem. "" (não é o caso), "espera" (acabou de entrar: o Slack leva até
    30 s para gravar a sessão no disco) ou "pronto"."""
    if not WINDOWS:
        return ""
    original, perfil = perfil_slack_windows()
    if not original or not _tem_conta(original) or _tem_conta(perfil):
        _conta_vista.clear()
        return ""
    return "pronto" if time.time() - _conta_vista.setdefault(original, time.time()) > 35 else "espera"


def trazer_login_windows() -> bool:
    """Fecha os dois Slacks e guarda de lado o perfil do Fio, que está sem conta: abrir de novo copia o perfil normal,
    agora com o login."""
    if login_no_slack_normal() != "pronto":
        return False
    _, perfil = perfil_slack_windows()
    fechar_slack_normal_windows("")   # nenhum fica: o do Fio também fecha, para soltar os arquivos
    velho = perfil + "-sem-conta"
    for _ in range(20):
        shutil.rmtree(velho, ignore_errors=True)
        try:
            if os.path.isdir(perfil):
                os.replace(perfil, velho)
            shutil.rmtree(velho, ignore_errors=True)
            _conta_vista.clear()
            return True
        except OSError:
            time.sleep(0.25)   # um processo do Slack ainda fechando
    _log_slack("não consegui trocar o perfil do Fio pelo que tem a conta")
    return False


def fechar_slack_normal_windows(perfil: str) -> None:
    """Fecha o Slack aberto do jeito normal (o do Fio fica, se o perfil dele vier). Com FIO_SLACK_BIN (o teste/rodar_windows.py), só um
    aberto por esse programa: o Slack de verdade de quem testa não fecha.

    Nunca com o /T do taskkill: ele fecha tudo o que o Slack abriu, e o navegador de um link clicado no Slack é um deles."""
    so = (os.environ.get("FIO_SLACK_BIN") or "").lower()
    fechados = set()
    for pid, _, cmd in _processos_slack():
        if "--type=" in cmd or (perfil and f"--user-data-dir={perfil}".lower() in cmd.lower()) or (so and so not in cmd.lower()):
            continue
        _encerrar_windows(pid)
        fechados.add(pid)
    # as partes do Slack (slack.exe --type=…) saem sozinhas com ele; a que travou é fechada por aqui
    for volta in range(40):
        if not slack_aberto():
            break
        if volta in (8, 24):
            for pid, pai, cmd in _processos_slack():
                if pai in fechados and "--type=" in cmd:
                    _encerrar_windows(pid)
        time.sleep(0.25)


def _encerrar_windows(pid: int) -> None:
    subprocess.run(["taskkill", "/PID", str(pid), "/F"], capture_output=True, **SEM_JANELA)


def json_seguro(texto: str):
    try:
        return json.loads(texto)
    except Exception:
        return None
