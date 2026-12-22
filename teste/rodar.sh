#!/usr/bin/env bash
# Experimenta o Fio SEM a sua conta real do Slack: sobe um "Slack de mentira"
# (conversas de roteiro) e abre o Fio contra ele. Nada toca o Slack de verdade.
#
#   teste/rodar.sh            # abre a janela do Fio no seu monitor
#   teste/rodar.sh --previa     # recarrega a janela ao mudar HTML/CSS/JS
#   teste/rodar.sh --offscreen  # roda escondido num Xvfb e salva um print em /tmp/fio-ultimo-print.png
#
# Ctrl+C encerra tudo.
set -euo pipefail
AQUI="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
cd "$AQUI"
SB="$(mktemp -d)"
PORT=9281
OFF=0; [ "${1:-}" = "--offscreen" ] && OFF=1

limpar(){ kill ${PIDS:-} 2>/dev/null || true; wait 2>/dev/null || true; rm -rf "$SB"; }
trap limpar EXIT
PIDS=""

echo "== Slack de mentira em http://127.0.0.1:8781 =="
python3 teste/fake-slack/server.py 8781 "${1:-}" >"$SB/fake.log" 2>&1 & PIDS="$PIDS $!"
sleep 1
echo "== Chromium (no lugar do Slack) na porta $PORT =="
chromium --headless=new --no-sandbox --disable-gpu --remote-debugging-port=$PORT \
  --user-data-dir="$SB/chrome" "http://127.0.0.1:8781/" >"$SB/chrome.log" 2>&1 & PIDS="$PIDS $!"
for i in $(seq 1 20); do curl -s http://127.0.0.1:$PORT/json/version >/dev/null && break; sleep 1; done

# já deixa três conversas sendo acompanhadas, clicando no ✦ como você faria:
# um canal (#proj-aurora), uma thread (#sales-system) e uma DM (@Ana Prado)
python3 - "$PORT" <<'PY'
import sys; sys.path.insert(0,".")
from fio.cdp import CDP
from fio.bridge import carregar_agente   # a mesma versão que a ponte põe: ela não troca o agente (e a fila) depois
ws=CDP.pick_slack(int(sys.argv[1])); c=CDP(ws); c.connect(); c.call("Runtime.enable")
c.evaluate(carregar_agente()[0], await_promise=False)
c.evaluate("window.__FIO._enqueue('C0AURO1',null,'teste')")
c.evaluate("""for (const [ch, txt] of [['C0SALES','fase 8'],['D0ANA01','orçamento']])
  [...document.querySelectorAll('[data-msg-channel-id='+ch+']')].find(e=>e.textContent.includes(txt))
    .querySelector('.fio-follow-btn').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))""", await_promise=False)
c.close()
PY

# Claude de mentira (respostas de roteiro, não gasta o limite do plano); CLAUDE_REAL=1 usa o de verdade
[ "${CLAUDE_REAL:-0}" = 1 ] || export PATH="$AQUI/teste/claude-falso:$PATH"
# lembrete e app do Slack de mentira, também com CLAUDE_REAL=1: "Lembrar" e "Abrir no Slack" não saem do teste
mkdir -p "$SB/slack-perfil"
export PATH="$AQUI/teste/bin-falso:$PATH" FAKE_BIN_LOG="$SB/bin-falso.log" FIO_SLACK_BIN="$AQUI/teste/bin-falso/slack" \
  FIO_SLACK_PERFIL="$SB/slack-perfil" XDG_STATE_HOME="$SB/state"
export FIO_IDIOMA=${FIO_IDIOMA:-pt} FIO_SEM_AVISO=1 FIO_SEM_BANDEJA=1 FIO_AGENDA_FALSA=1 FIO_SLACK_PORT=$PORT FIO_CADENCIA=6 XDG_DATA_HOME="$SB/data" FIO_APP_ID=io.writechoice.fio.teste
if [ "${1:-}" = "--previa" ]; then
  export FIO_APP_ID=io.writechoice.fio.previa FIO_CLAUDE="$AQUI/teste/claude-falso/claude" FIO_DOWNLOADS="$SB/downloads"
  export XDG_CACHE_HOME="$SB/cache" FIO_SIZE=1440x900
  python3 -u teste/previa.py
elif [ "$OFF" = 1 ]; then
  Xvfb :149 -screen 0 1280x820x24 -nolisten tcp >/dev/null 2>&1 & PIDS="$PIDS $!"
  sleep 1
  # sem moldura: o print não muda com o desktop de quem roda (na janela do monitor vale a escolha do desktop)
  FIO_MOLDURA=0 FIO_SIZE=1280x820 GDK_BACKEND=x11 DISPLAY=:149 env -u WAYLAND_DISPLAY python3 -m fio >"$SB/app.log" 2>&1 & PIDS="$PIDS $!"
  sleep "${ESPERA:-50}"
  # fora do git: teste/ultimo-print.png é a imagem do README (PRINT=teste/ultimo-print.png troca ela de propósito)
  OUT="${PRINT:-${TMPDIR:-/tmp}/fio-ultimo-print.png}"
  DISPLAY=:149 import -window root "$OUT" 2>/dev/null || true
  echo "print salvo em $OUT"
else
  echo "== Abrindo o Fio (feche a janela para encerrar) =="
  python3 -m fio
fi
