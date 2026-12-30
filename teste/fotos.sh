#!/usr/bin/env bash
# Prints da janela do Fio contra o Slack de mentira e um Claude de mentira (não gasta o limite do plano).
#
#   FOTOS=/pasta teste/fotos.sh preparar          # sobe Slack falso + Chromium + Xvfb, deixa 3 conversas acompanhadas
#   FOTOS=/pasta teste/fotos.sh foto nome 'js' [s] # abre o Fio, roda o js na página, espera s segundos e salva nome.png
#   FOTOS=/pasta teste/fotos.sh parar              # encerra o que o "preparar" subiu
#
# Tudo fica em $FOTOS (dados do Fio, logs, prints). Nada toca o Slack nem o Claude de verdade.
set -euo pipefail
AQUI="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
cd "$AQUI"
F="${FOTOS:?defina FOTOS=/uma/pasta}"
mkdir -p "$F"
# portas e tela podem mudar para rodar dois ambientes ao mesmo tempo (ex.: FAKE=8791 PORT=9291 TELA=:159 APPID=io.writechoice.fio.print2)
FAKE="${FAKE:-8781}"
PORT="${PORT:-9281}"
TELA="${TELA:-:149}"
APPID="${APPID:-io.writechoice.fio.print}"

app_env(){
  # lembrete e app do Slack de mentira (teste/bin-falso): "Lembrar" e "Abrir no Slack" só ficam em $F/bin-falso.log
  mkdir -p "$F/slack-perfil"
  export PATH="$AQUI/teste/bin-falso:$AQUI/teste/claude-falso:$PATH" FIO_IDIOMA=${FIO_IDIOMA:-pt} FIO_SEM_AVISO=1 FIO_SEM_BANDEJA=1 FIO_SLACK_PORT=$PORT FIO_CADENCIA=6 \
    XDG_DATA_HOME="$F/data" FIO_APP_ID="$APPID" FIO_SIZE="${TAMANHO:-1440x900}" \
    GDK_BACKEND=x11 DISPLAY=$TELA FIO_DOWNLOADS="$F/downloads" \
    FAKE_BIN_LOG="$F/bin-falso.log" FIO_SLACK_BIN="$AQUI/teste/bin-falso/slack" FIO_SLACK_PERFIL="$F/slack-perfil" \
    XDG_STATE_HOME="$F/state" FIO_MOLDURA=0   # sem moldura: o print não muda com o desktop de quem roda
  unset WAYLAND_DISPLAY
}

case "${1:-}" in
preparar)
  python3 teste/fake-slack/server.py "$FAKE" >"$F/fake.log" 2>&1 & echo $! >"$F/pids"
  sleep 1
  chromium --headless=new --no-sandbox --disable-gpu --remote-debugging-port=$PORT \
    --user-data-dir="$F/chrome" "http://127.0.0.1:$FAKE/" >"$F/chrome.log" 2>&1 & echo $! >>"$F/pids"
  Xvfb $TELA -screen 0 1440x900x24 -nolisten tcp >/dev/null 2>&1 & echo $! >>"$F/pids"
  for i in $(seq 1 20); do curl -s http://127.0.0.1:$PORT/json/version >/dev/null && break; sleep 1; done
  python3 - "$PORT" <<'PY'
import sys; sys.path.insert(0,".")
from fio.cdp import CDP
from fio.bridge import carregar_agente   # a mesma versão que a ponte põe: ela não troca o agente (e a fila) depois
ws=CDP.pick_slack(int(sys.argv[1])); c=CDP(ws); c.connect(); c.call("Runtime.enable")
c.evaluate("new Promise(ok => { const ve = () => document.readyState === 'complete' ? ok() : setTimeout(ve, 50); ve(); })")
c.evaluate(carregar_agente()[0], await_promise=False)
c.evaluate("window.__FIO._enqueue('C0AURO1',null,'teste')")
c.evaluate("""for (const [ch, txt] of [['C0SALES','fase 8'],['D0ANA01','orçamento do GitBook']])
  [...document.querySelectorAll('[data-msg-channel-id='+ch+']')].find(e=>e.textContent.includes(txt))
    .querySelector('.fio-follow-btn').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))""", await_promise=False)
c.close()
PY
  echo "pronto: $F"
  ;;
foto)
  nome="$2"; js="${3:-}"; espera="${4:-14}"
  app_env
  FIO_TESTE_JS="$js" python3 -m fio >>"$F/app.log" 2>&1 & APP=$!
  sleep "$espera"
  import -window root "$F/$nome.png" 2>/dev/null || true
  kill "$APP" 2>/dev/null || true; wait "$APP" 2>/dev/null || true
  echo "$F/$nome.png"
  ;;
parar)
  [ -f "$F/pids" ] && while read -r p; do kill "$p" 2>/dev/null || true; done <"$F/pids"
  # espera fecharem: o Chromium ainda grava na pasta enquanto sai, e quem apaga a pasta depois a deixaria pela metade
  [ -f "$F/pids" ] && while read -r p; do
    for _ in $(seq 1 50); do kill -0 "$p" 2>/dev/null || break; sleep 0.1; done
  done <"$F/pids"
  rm -f "$F/pids"
  ;;
*) sed -n 2,9p "$0"; exit 1 ;;
esac
