#!/usr/bin/env bash
# Instala o Fio para o seu usuário (sem sudo): atalhos no menu, o Slack passando
# a abrir com a porta que o Fio usa, e os comandos `fio` e `fio-slack` no PATH.
# Nada é alterado dentro do Slack. Desfaz com:  ./instalar.sh --remover
set -euo pipefail

AQUI="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
APPS="$HOME/.local/share/applications"
BIN="$HOME/.local/bin"
ICONS="$HOME/.local/share/icons/hicolor/scalable/apps"
SLACK_BAK="$APPS/slack.desktop.fio-bak"

remover() {
  rm -f "$BIN/fio" "$BIN/fio-slack" "$APPS/fio.desktop" "$ICONS/fio.svg"
  if [ -f "$SLACK_BAK" ]; then
    mv -f "$SLACK_BAK" "$APPS/slack.desktop"
    echo "Slack: atalho restaurado."
  else
    rm -f "$APPS/slack.desktop"
  fi
  update-desktop-database "$APPS" 2>/dev/null || true
  echo "Fio removido. (os dados em ~/.local/share/fio foram mantidos)"
  if [ -d "$HOME/.config/Slack-fio" ]; then
    echo "O perfil do Slack usado pelo Fio ficou em ~/.config/Slack-fio (tem o seu login)."
    echo "O Slack volta a abrir com o perfil normal; apague essa pasta se não for mais usar."
  fi
  exit 0
}
[ "${1:-}" = "--remover" ] && remover

echo "==> Conferindo o necessário"
falta=0
python3 -c "import gi; gi.require_version('Gtk','4.0'); gi.require_version('WebKit','6.0'); from gi.repository import Gtk,WebKit" 2>/dev/null \
  || { echo "  faltam GTK4/WebKit6 para Python: sudo pacman -S python-gobject gtk4 webkitgtk-6.0"; falta=1; }
command -v wl-paste >/dev/null || { echo "  falta wl-clipboard: sudo pacman -S wl-clipboard"; falta=1; }
command -v claude   >/dev/null || { echo "  falta o claude (Claude Code) no PATH"; falta=1; }
command -v slack    >/dev/null || { echo "  o Slack não está instalado em /usr/bin/slack"; falta=1; }
# opcional: a agenda vem do Thunderbird (calendário com "Suporte offline"); para ler, precisa do dateutil
python3 -c "import dateutil" 2>/dev/null \
  || echo "  (opcional) para ver suas reuniões: sudo pacman -S python-dateutil, e o Thunderbird com a agenda em modo offline"
[ "$falta" = 1 ] && { echo "Resolva os itens acima e rode de novo."; exit 1; }

echo "==> Instalando comandos em $BIN"
mkdir -p "$BIN" "$APPS" "$ICONS"
chmod +x "$AQUI/bin/fio" "$AQUI/bin/fio-slack"
ln -sf "$AQUI/bin/fio" "$BIN/fio"
ln -sf "$AQUI/bin/fio-slack" "$BIN/fio-slack"
cp -f "$AQUI/ui/fio.svg" "$ICONS/fio.svg"

echo "==> Atalho do Fio no menu"
cat > "$APPS/fio.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Fio
Comment=Acompanhar o Slack com o Claude
Exec=$AQUI/bin/fio
Icon=fio
Terminal=false
Categories=Network;Utility;
StartupWMClass=io.writechoice.fio
EOF

echo "==> Fazendo o Slack abrir com a porta do Fio"
# guarda o override antigo do usuário só uma vez (o do sistema fica intacto)
if [ -f "$APPS/slack.desktop" ] && [ ! -f "$SLACK_BAK" ]; then
  cp -f "$APPS/slack.desktop" "$SLACK_BAK"
fi
cat > "$APPS/slack.desktop" <<EOF
[Desktop Entry]
Name=Slack
StartupWMClass=Slack
Comment=Slack Desktop (acompanhado pelo Fio)
GenericName=Slack Client for Linux
Exec=$AQUI/bin/fio-slack %U
Icon=slack
Type=Application
StartupNotify=true
Categories=GNOME;GTK;Network;InstantMessaging;
MimeType=x-scheme-handler/slack;
EOF

update-desktop-database "$APPS" 2>/dev/null || true

cat <<EOF

Pronto. O Fio está no menu (e o comando \`fio\`).

Um passo único: para o Claude conseguir ler, o Slack precisa ser aberto pelo Fio.
  1. Feche o Slack POR COMPLETO (clique direito na bandeja → Sair; Super+W não basta).
  2. Abra o Slack de novo pelo menu (ou rode \`fio-slack\`).
  3. Abra o Fio.

No Slack, passe o mouse numa mensagem e clique no ✦, ou copie o link de uma
mensagem (⋯ → Copiar link): o Fio pergunta se quer que o Claude acompanhe.
EOF
