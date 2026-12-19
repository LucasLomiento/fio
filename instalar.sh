#!/usr/bin/env bash
# Instala o Fio para o seu usuário (sem sudo): o Fio no menu de aplicativos, o
# Slack passando a abrir com a porta que o Fio usa, e os comandos `fio` e
# `fio-slack` em ~/.local/bin. Nada é alterado dentro do Slack.
#
#   ./instalar.sh            instala (de um pacote baixado: copia para ~/.local/lib/fio;
#                            de um clone do git: usa a própria pasta, para quem mexe no código)
#   ./instalar.sh --remover  desinstala (os seus dados em ~/.local/share/fio ficam)
set -euo pipefail

AQUI="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
DADOS="${XDG_DATA_HOME:-$HOME/.local/share}"
APPS="$DADOS/applications"
BIN="$HOME/.local/bin"
ICONS="$DADOS/icons/hicolor/scalable/apps"
DESTINO="$HOME/.local/lib/fio"

if [ -t 1 ]; then V=$'\033[32m'; A=$'\033[33m'; N=$'\033[1m'; R=$'\033[0m'; else V= A= N= R=; fi
ok()    { printf '%s✓%s %s\n' "$V" "$R" "$*"; }
aviso() { printf '%s!%s %s\n' "$A" "$R" "$*"; }
tem()   { command -v "$1" >/dev/null 2>&1; }
# um caminho no Exec= de um .desktop: entre aspas (um espaço não separa o comando), com \ " ` $ escapados e % dobrado
exec_desktop() { printf '"%s"' "$(printf '%s' "$1" | sed -e 's/\\/\\\\\\\\/g' -e 's/["`$]/\\\\&/g' -e 's/%/%%/g')"; }

# o atalho do Slack que o menu usa: o do pacote (slack.desktop), o do snap ou o do flatpak.
# O Fio põe um com o mesmo nome na sua pasta, que vale no lugar do original.
SLACK_ID=""; SLACK_ORIGINAL=""
for id in slack.desktop slack_slack.desktop com.slack.Slack.desktop; do
  for d in /usr/share/applications /usr/local/share/applications /var/lib/snapd/desktop/applications \
           /var/lib/flatpak/exports/share/applications "$DADOS/flatpak/exports/share/applications"; do
    if [ -f "$d/$id" ]; then SLACK_ID="$id"; SLACK_ORIGINAL="$d/$id"; break 2; fi
  done
done
[ -n "$SLACK_ID" ] || SLACK_ID="slack.desktop"
SLACK_BAK="$APPS/$SLACK_ID.fio-bak"
# o "Launch on Login" do Slack do pacote (deb, rpm)
AUTOSTART="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/slack.desktop"

remover() {
  rm -f "$BIN/fio" "$BIN/fio-slack" "$APPS/fio.desktop" "$ICONS/fio.svg" "$ICONS/fio-symbolic.svg"
  rm -rf "$DESTINO"
  if [ -f "$SLACK_BAK" ]; then
    mv -f "$SLACK_BAK" "$APPS/$SLACK_ID"
    ok "Slack: atalho restaurado."
  elif grep -qs "fio-slack" "$APPS/$SLACK_ID"; then
    rm -f "$APPS/$SLACK_ID"
  fi
  # o Slack ao entrar volta ao original (se a opção foi desligada depois, fica desligada)
  if grep -qs "fio-slack" "$AUTOSTART"; then
    rm -f "$AUTOSTART"
    if [ -e "$AUTOSTART.fio-bak" ] || [ -L "$AUTOSTART.fio-bak" ]; then mv -f "$AUTOSTART.fio-bak" "$AUTOSTART"
    elif [ -n "$SLACK_ORIGINAL" ]; then ln -s "$SLACK_ORIGINAL" "$AUTOSTART"; fi
    ok "Slack ao entrar no computador: atalho restaurado."
  fi
  rm -f "$AUTOSTART.fio-bak"
  tem update-desktop-database && update-desktop-database "$APPS" 2>/dev/null || true
  ok "Fio removido. (os seus dados em ~/.local/share/fio foram mantidos)"
  for p in "$HOME/.config/Slack-fio" "$HOME/.var/app/com.slack.Slack/config/Slack-fio" "$HOME/snap/slack/common/Slack-fio"; do
    if [ -d "$p" ]; then
      echo "O perfil do Slack usado pelo Fio ficou em $p (tem o seu login)."
      echo "O Slack volta a abrir com o perfil normal; apague essa pasta se não for mais usar."
    fi
  done
  exit 0
}
[ "${1:-}" = "--remover" ] && remover

# --- o que precisa ------------------------------------------------------------------------------
echo "${N}Conferindo o necessário${R}"
if tem pacman; then GER=pacman; elif tem apt-get; then GER=apt; elif tem dnf; then GER=dnf; elif tem zypper; then GER=zypper; else GER=; fi
pacotes() {   # o comando que instala o que falta, na distro de quem roda
  case "$GER:$1" in
    pacman:gtk) echo "sudo pacman -S --needed python-gobject gtk4 webkitgtk-6.0" ;;
    apt:gtk)    echo "sudo apt install python3-gi gir1.2-gtk-4.0 gir1.2-webkit-6.0" ;;
    dnf:gtk)    echo "sudo dnf install python3-gobject gtk4 webkitgtk6.0" ;;
    zypper:gtk) echo "sudo zypper install python3-gobject typelib-1_0-Gtk-4_0 typelib-1_0-WebKit-6_0" ;;
    *:gtk)      echo "instale o PyGObject, o GTK 4 e o WebKitGTK 6.0 pelo gerenciador de pacotes" ;;
    pacman:not) echo "sudo pacman -S --needed libnotify" ;;
    apt:not)    echo "sudo apt install libnotify-bin" ;;
    dnf:not)    echo "sudo dnf install libnotify" ;;
    *:not)      echo "instale o libnotify (comando notify-send)" ;;
    pacman:cal) echo "sudo pacman -S --needed python-dateutil" ;;
    apt:cal)    echo "sudo apt install python3-dateutil" ;;
    dnf:cal)    echo "sudo dnf install python3-dateutil" ;;
    *:cal)      echo "instale o python-dateutil" ;;
  esac
}
# o Python com o GTK 4 e o WebKit 6: o python3 do PATH pode ser o do conda, do pyenv ou de um venv, sem eles
# (o bin/fio procura na mesma ordem)
PY=""; TESTADOS=""
for p in "$(command -v python3 || true)" /usr/bin/python3 /usr/local/bin/python3; do
  [ -n "$p" ] && [ -x "$p" ] || continue
  case " $TESTADOS " in *" $p "*) continue ;; esac
  TESTADOS="${TESTADOS:+$TESTADOS }$p"
  if "$p" -c "import gi; gi.require_version('Gtk','4.0'); gi.require_version('WebKit','6.0'); from gi.repository import Gtk, WebKit" 2>/dev/null; then
    PY="$p"; break
  fi
done
[ -n "$TESTADOS" ] || { aviso "falta o Python 3"; exit 1; }
if [ -z "$PY" ]; then
  aviso "faltam o GTK 4 e o WebKitGTK 6.0 para o Python (testei: $TESTADOS):"
  echo "    $(pacotes gtk)"
  echo "  (no Debian, só a partir do 13; no Ubuntu, a partir do 24.04; no Fedora, do 39)"
  echo "Instale e rode de novo."
  exit 1
fi
ok "GTK 4 e WebKitGTK 6.0 ($PY)"
# o resto não impede de instalar: a janela do Fio mostra o que falta e ajuda a conectar
TEM_SLACK=""
if [ -x /usr/bin/slack ] || [ -x /snap/bin/slack ] || tem slack || [ "$SLACK_ID" = "com.slack.Slack.desktop" ]; then
  ok "Slack"; TEM_SLACK=1
else
  aviso "não achei o app do Slack: instale de slack.com/downloads/linux (o Fio lê pelo app)"
fi
CLAUDE="$(PATH="$PATH:$HOME/.local/bin:$HOME/.claude/local" command -v claude || true)"
if [ -n "$CLAUDE" ]; then ok "Claude Code ($CLAUDE)"
else aviso "falta o Claude Code: curl -fsSL https://claude.ai/install.sh | bash   (e depois rode \`claude\` uma vez para entrar)"; fi
tem notify-send && ok "avisos na área de trabalho" || aviso "(opcional) para os avisos de tarefas: $(pacotes not)"
"$PY" -c "import dateutil" 2>/dev/null \
  || aviso "(opcional) para ver as suas reuniões (vêm do Thunderbird, com a agenda em modo offline): $(pacotes cal)"

# --- onde o Fio fica ----------------------------------------------------------------------------
if [ -e "$AQUI/.git" ]; then
  APP="$AQUI"   # clone do git (ou worktree): usa esta pasta (mudou o código, é só reabrir o Fio)
  echo "${N}Usando esta pasta${R} ($APP)"
else
  echo "${N}Copiando o Fio${R} para $DESTINO"
  rm -rf "$DESTINO.tmp"; mkdir -p "$DESTINO.tmp"
  cp -r "$AQUI/bin" "$AQUI/fio" "$AQUI/ui" "$AQUI/instalar.sh" "$DESTINO.tmp/"
  if [ -f "$AQUI/VERSAO" ]; then
    cp "$AQUI/VERSAO" "$DESTINO.tmp/"
  else
    # sem o VERSAO do pacote (o ZIP do GitHub): a versão vem do código, para o Fio conseguir se atualizar
    VER="$(sed -n "s/^__version__ = [\"']\([0-9][0-9.]*\)[\"']\$/\1/p" "$AQUI/fio/__init__.py" | head -1 || true)"
    [ -z "$VER" ] || echo "$VER" > "$DESTINO.tmp/VERSAO"
  fi
  find "$DESTINO.tmp" -name __pycache__ -prune -exec rm -rf {} +
  rm -rf "$DESTINO"; mv "$DESTINO.tmp" "$DESTINO"
  APP="$DESTINO"
fi

mkdir -p "$BIN" "$APPS" "$ICONS"
chmod +x "$APP/bin/fio" "$APP/bin/fio-slack"
ln -sf "$APP/bin/fio" "$BIN/fio"
ln -sf "$APP/bin/fio-slack" "$BIN/fio-slack"
cp -f "$APP/ui/fio.svg" "$APP/ui/fio-symbolic.svg" "$ICONS/"
ok "comandos fio e fio-slack em $BIN"

cat > "$APPS/fio.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Fio
Comment=Acompanhar o Slack com o Claude
Exec=$(exec_desktop "$APP/bin/fio")
Icon=fio
Terminal=false
Categories=Network;Utility;
StartupWMClass=io.writechoice.fio
EOF
ok "Fio no menu de aplicativos"

# o atalho do Slack que abre pelo Fio ($1: o fio-slack)
atalho_slack() {
  cat <<EOF
[Desktop Entry]
Name=Slack
StartupWMClass=Slack
Comment=Slack (acompanhado pelo Fio)
GenericName=Slack Client for Linux
Exec=$(exec_desktop "$1") %U
Icon=${ICONE_SLACK:-slack}
Type=Application
StartupNotify=true
Categories=GNOME;GTK;Network;InstantMessaging;
MimeType=x-scheme-handler/slack;
EOF
}
if [ -n "$TEM_SLACK" ]; then
  # o Slack do menu passa a abrir pelo Fio (com a porta); o atalho antigo da sua pasta fica guardado
  if [ -f "$APPS/$SLACK_ID" ] && ! grep -qs "fio-slack" "$APPS/$SLACK_ID" && [ ! -f "$SLACK_BAK" ]; then
    cp -f "$APPS/$SLACK_ID" "$SLACK_BAK"
  fi
  ICONE_SLACK="$(sed -n 's/^Icon=//p' "${SLACK_ORIGINAL:-/dev/null}" 2>/dev/null | head -1)"
  atalho_slack "$APP/bin/fio-slack" > "$APPS/$SLACK_ID"
  tem update-desktop-database && update-desktop-database "$APPS" 2>/dev/null || true
  ok "Slack do menu abrindo pelo Fio"
  # O "Launch on Login" do Slack (deb, rpm) é um link para o atalho do sistema, que abre o Slack sem a porta. Vira
  # o atalho do Fio, com o mesmo nome: o Slack só confere se o arquivo existe (a opção continua ligada, e
  # desligar apaga o arquivo). O original fica guardado para o --remover.
  if { [ -e "$AUTOSTART" ] || [ -L "$AUTOSTART" ]; } && ! grep -qs "fio-slack" "$AUTOSTART"; then
    if [ -e "$AUTOSTART.fio-bak" ] || [ -L "$AUTOSTART.fio-bak" ]; then rm -f "$AUTOSTART"
    else mv -f "$AUTOSTART" "$AUTOSTART.fio-bak"; fi
    atalho_slack "$BIN/fio-slack" > "$AUTOSTART"
    ok "Slack ao entrar no computador também abrindo pelo Fio"
  fi
else
  aviso "atalho do Slack não criado: depois de instalar o Slack, rode ./instalar.sh de novo"
fi

case ":$PATH:" in *":$BIN:"*) ;; *) aviso "$BIN não está no seu PATH: o Fio abre pelo menu; para o comando \`fio\`, ponha essa pasta no PATH" ;; esac

cat <<EOF

${N}Pronto.${R} O Fio está no menu de aplicativos.

Um passo único: para o Claude conseguir ler, o Slack precisa ser aberto pelo Fio.
  Abra o Fio. Ele confere tudo. Se o Slack já estiver aberto, clique em
  "Fechar e reabrir o Slack" (ou feche o Slack com Ctrl+Q e clique em "Abrir o Slack pelo Fio").

Para desinstalar: $APP/instalar.sh --remover  (ou ./instalar.sh --remover no pacote)
EOF
