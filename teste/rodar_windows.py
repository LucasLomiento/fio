#!/usr/bin/env python3
"""O teste/rodar.sh do Windows: experimenta o Fio SEM a sua conta real do Slack nem o seu Claude.

Sobe o Slack de mentira (teste/fake-slack), um Edge escondido no lugar do Slack, deixa três conversas acompanhadas
(um canal, uma thread e uma DM, clicando no ✦ como você faria) e abre o Fio contra ele, com o Claude de mentira
(teste/claude-falso). A janela do Fio (WebView2) abre com a porta do DevTools
(WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS), por onde o teste confere a página e tira o print. Nada toca o Slack nem o
Claude de verdade.

Rode com o Python que tem o pywebview (o do build: build\\windows\\venv\\Scripts\\python.exe):

    python teste\\rodar_windows.py                    abre o Fio (feche a janela para encerrar)
    python teste\\rodar_windows.py --print            confere a janela e salva teste\\ultimo-print-windows.png
    python teste\\rodar_windows.py --print "abrirChat('C0AURO1')"     o mesmo, numa tela específica
    python teste\\rodar_windows.py --print --exe build\\windows\\dist\\Fio\\Fio.exe   o mesmo, com o Fio.exe empacotado

CLAUDE_REAL=1 usa o Claude de verdade. ESPERA=segundos muda quanto o --print espera (padrão 40).
"""
from __future__ import annotations

import base64
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

AQUI = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, AQUI)
from fio.bridge import carregar_agente  # noqa: E402
from fio.cdp import CDP  # noqa: E402

FAKE = 8781
PORTA = 9281          # o "Slack"
PORTA_JANELA = 9283   # o DevTools da janela do Fio (WebView2)


def esperar(cond, segundos=20.0, passo=0.25):
    fim = time.time() + segundos
    while time.time() < fim:
        try:
            v = cond()
            if v:
                return v
        except Exception:
            pass
        time.sleep(passo)
    return None


def navegador() -> str | None:
    pf86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
    pf = os.environ.get("ProgramFiles", r"C:\Program Files")
    for c in (os.path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
              os.path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
              os.path.join(pf, "Google", "Chrome", "Application", "chrome.exe")):
        if os.path.exists(c):
            return c
    return shutil.which("msedge") or shutil.which("chrome")


def processos(nome: str) -> list[tuple[int, str]]:
    ps = ("[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter \"Name='%s'\" | "
          "ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }") % nome
    out = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, encoding="utf-8",
                         errors="replace").stdout
    r = []
    for linha in out.splitlines():
        pid, _, cmd = linha.partition("\t")
        if pid.strip().isdigit():
            r.append((int(pid), cmd))
    return r


def main() -> int:
    args = sys.argv[1:]
    imprimir = "--print" in args
    exe = None
    if "--exe" in args:
        i = args.index("--exe")
        exe = os.path.abspath(args[i + 1])
        del args[i:i + 2]
    js_teste = next((a for a in args if not a.startswith("--")), "")
    sb = tempfile.mkdtemp(prefix="fio-teste-")
    procs: list[subprocess.Popen] = []
    try:
        print(f"== Slack de mentira em http://127.0.0.1:{FAKE} ==")
        procs.append(subprocess.Popen([sys.executable, os.path.join(AQUI, "teste", "fake-slack", "server.py"),
                                       str(FAKE)], stdout=open(os.path.join(sb, "fake.log"), "w"),
                                      stderr=subprocess.STDOUT))
        # sem o proxy do sistema: com proxy configurado no Windows, até o 127.0.0.1 iria por ele
        sem_proxy = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        if not esperar(lambda: sem_proxy.open(f"http://127.0.0.1:{FAKE}/", timeout=2).status == 200, 10):
            print("o Slack de mentira não subiu")
            return 1
        nav = navegador()
        print(f"== {os.path.basename(nav)} (no lugar do Slack) na porta {PORTA} ==")
        procs.append(subprocess.Popen([nav, "--headless=new", "--disable-gpu", f"--remote-debugging-port={PORTA}",
                                       f"--user-data-dir={os.path.join(sb, 'slack')}", "--no-first-run",
                                       "--disable-extensions", f"http://127.0.0.1:{FAKE}/"],
                                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        # a página do Slack falso (um Edge com extensões por política pode abrir outras páginas junto)
        ws = esperar(lambda: next((t["webSocketDebuggerUrl"] for t in CDP.targets(PORTA) if t.get("type") == "page"
                                   and t.get("url", "").startswith(f"http://127.0.0.1:{FAKE}")), None), 20)
        if not ws:
            print("o navegador no lugar do Slack não abriu")
            return 1
        c = CDP(ws)
        c.connect()
        c.call("Runtime.enable")
        esperar(lambda: c.evaluate("""[['C0SALES','fase 8'],['D0ANA01','orçamento']].every(([ch, txt]) =>
          [...document.querySelectorAll('[data-msg-channel-id='+ch+']')].some(e=>e.textContent.includes(txt)))"""), 20)
        # a mesma versão que a ponte põe: ela não troca o agente (e a fila de acompanhar) depois
        c.evaluate(carregar_agente()[0], await_promise=False)
        esperar(lambda: c.evaluate("document.querySelectorAll('.fio-follow-btn').length > 1"), 10)
        c.evaluate("window.__FIO._enqueue('C0AURO1',null,'teste')")
        c.evaluate("""for (const [ch, txt] of [['C0SALES','fase 8'],['D0ANA01','orçamento']])
          [...document.querySelectorAll('[data-msg-channel-id='+ch+']')].find(e=>e.textContent.includes(txt))
            .querySelector('.fio-follow-btn').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))""",
                   await_promise=False)
        c.close()

        amb = dict(os.environ, FIO_IDIOMA="pt", FIO_SEM_AVISO="1", FIO_SLACK_PORT=str(PORTA), FIO_CADENCIA="6",
                   FIO_SEM_WSL="1",
                   CODEX_HOME=os.path.join(sb, "codex"), GEMINI_CLI_HOME=os.path.join(sb, "gemini"),
                   XDG_DATA_HOME=os.path.join(sb, "data"), FIO_APP_ID="io.writechoice.fio.teste",
                   FIO_DOWNLOADS=os.path.join(sb, "downloads"), PYTHONUTF8="1",
                   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f"--remote-debugging-port={PORTA_JANELA}")
        # o Slack que o Fio abriria (Abrir no Slack, links slack://, Abrir o Slack pelo Fio): um .cmd que só anota
        # a chamada, com o perfil dentro da pasta do teste. Nem o Slack nem o %APPDATA%\Slack-fio de verdade abrem, e
        # com o FIO_SLACK_BIN o "Fechar e reabrir o Slack" não fecha o seu Slack (sistema.fechar_slack_normal_windows).
        slack_falso = os.path.join(sb, "slack-falso.cmd")
        with open(slack_falso, "w", encoding="ascii") as f:
            f.write('@echo chamado>>"%~dp0slack-falso.log"\n')
        amb.update(FIO_SLACK_BIN=slack_falso, FIO_SLACK_PERFIL=os.path.join(sb, "slack-fio"))
        if os.environ.get("CLAUDE_REAL") != "1":
            amb["CLAUDE_CONFIG_DIR"] = os.path.join(sb, "claude")
            amb["FIO_CLAUDE"] = os.path.join(AQUI, "teste", "claude-falso", "claude")
        amb.setdefault("FIO_SIZE", "1440x900")
        if js_teste:
            amb["FIO_TESTE_JS"] = js_teste

        print("== Abrindo o Fio" + ("" if imprimir else " (feche a janela para encerrar)") + " ==")
        app = subprocess.Popen([exe] if exe else [sys.executable, "-m", "fio"], cwd=AQUI, env=amb,
                               stdout=open(os.path.join(sb, "app.log"), "w", encoding="utf-8"),
                               stderr=subprocess.STDOUT)
        procs.append(app)
        if not imprimir:
            app.wait()
            return 0

        alvo = esperar(lambda: next((t for t in CDP.targets(PORTA_JANELA) if t.get("type") == "page"
                                     and "index.html" in t.get("url", "")), None), 40)
        if not alvo:
            print("FALHOU  a janela do Fio não carregou a página")
            print(open(os.path.join(sb, "app.log"), encoding="utf-8").read()[-2000:])
            return 1
        pg = CDP(alvo["webSocketDebuggerUrl"])
        pg.connect()
        falhas = []

        def ok(nome, cond, extra=""):
            print(("ok    " if cond else "FALHOU") + f"  {nome}" + (f"  ({extra})" if extra else ""))
            if not cond:
                falhas.append(nome)

        tem_d = "typeof D !== 'undefined' && D"
        ok("a página do Fio carregou", esperar(lambda: pg.evaluate("typeof window.__render === 'function'"), 15))
        ok("a página fala com o Python (pronto → estado)", esperar(lambda: pg.evaluate(f"!!({tem_d} && D.config)"), 20))
        ok("o Fio leu o Slack de mentira", esperar(lambda: pg.evaluate(f"!!({tem_d} && D.teamName)"), 60), "nome do time")
        if pg.evaluate("typeof fecharBoasVindas === 'function'"):
            pg.evaluate("fecharBoasVindas()")   # o print mostra o painel, não as boas-vindas
        espera = float(os.environ.get("ESPERA", "40"))
        print(f"== esperando {espera:.0f} s o Claude de mentira ler as conversas ==")
        time.sleep(espera)
        n = pg.evaluate(f"Object.keys(({tem_d} && D.seguidas) || {{}}).length")
        ok("três conversas acompanhadas", n == 3, f"{n}")
        lidas = pg.evaluate(f"Object.values(({tem_d} && D.seguidas) || {{}}).filter(c => c.caderno || c.analise).length")
        ok("o Claude (de mentira) leu as conversas", (lidas or 0) >= 1, f"{lidas}")
        png = pg.call("Page.captureScreenshot", {"format": "png"}, timeout=30)["data"]
        saida = os.path.join(AQUI, "teste", "ultimo-print-windows.png")
        with open(saida, "wb") as f:
            f.write(base64.b64decode(png))
        print(f"print salvo em {saida}")
        pg.close()
        print("\n" + ("tudo certo" if not falhas else f"{len(falhas)} falha(s): " + ", ".join(falhas)))
        return 1 if falhas else 0
    finally:
        # o msedge.exe aberto passa a vez para outro processo: os navegadores do teste fecham pelo perfil
        for pid, cmd in processos("msedge.exe"):
            if sb.lower() in cmd.lower() and "--type=" not in cmd:
                subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)
        for p in reversed(procs):
            if p.poll() is None:
                subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
        # o WebView2 e o Edge ainda podem estar soltando os arquivos: tenta mais umas vezes antes de deixar a pasta
        for _ in range(5):
            time.sleep(1)
            shutil.rmtree(sb, ignore_errors=True)
            if not os.path.exists(sb):
                break


if __name__ == "__main__":
    sys.exit(main())
