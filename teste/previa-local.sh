#!/usr/bin/env bash
# Perfil descartável, Slack real. O processo pai remove a pasta só depois que o Fio fecha.
set -euo pipefail
umask 077
cd "$(dirname "$(readlink -f "$0")")/.."
exec python3 -B -m teste.previa_local "$@"
