#!/usr/bin/env bash
# Monta o pacote de instalação do Fio para Linux: dist/fio-<versão>-linux.tar.gz (+ .sha256).
# Quem recebe: extrai, entra na pasta e roda ./instalar.sh (sem sudo).
set -euo pipefail
RAIZ="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
cd "$RAIZ"
VER="$(python3 -c 'import fio; print(fio.__version__)')"
NOME="fio-$VER-linux"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/$NOME" dist
# só o que está no git (nada de rascunho local), sem os testes e as notas de desenvolvimento
git archive --format=tar HEAD bin fio ui instalar.sh README.md | tar -x -C "$TMP/$NOME"
[ -z "$(git status --porcelain -- bin fio ui instalar.sh)" ] || echo "aviso: há mudanças não salvas no git que NÃO entram no pacote" >&2
echo "$VER" > "$TMP/$NOME/VERSAO"
chmod +x "$TMP/$NOME/instalar.sh" "$TMP/$NOME/bin/fio" "$TMP/$NOME/bin/fio-slack"
tar -C "$TMP" --owner=0 --group=0 --sort=name -czf "dist/$NOME.tar.gz" "$NOME"
(cd dist && sha256sum "$NOME.tar.gz" > "$NOME.tar.gz.sha256")
echo "dist/$NOME.tar.gz ($(du -h "dist/$NOME.tar.gz" | cut -f1))"
