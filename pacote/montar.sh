#!/usr/bin/env bash
# Monta o pacote de instalação do Fio para Linux: dist/fio-<versão>-linux.tar.gz (+ .sha256).
# Quem recebe: extrai, entra na pasta e roda ./instalar.sh (sem sudo).
set -euo pipefail
RAIZ="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
cd "$RAIZ"
# O pacote sai do último commit: com mudanças não salvas, a versão e o código podem não bater, e o atualizador
# de todo mundo recusaria o pacote.
if [ -n "$(git status --porcelain -- bin fio ui instalar.sh)" ]; then
  echo "há mudanças não salvas no git em bin, fio, ui ou instalar.sh: faça o commit antes de montar o pacote" >&2
  exit 1
fi
VER="$(git show HEAD:fio/__init__.py | sed -n 's/^__version__ = "\(.*\)"$/\1/p')"
[ -n "$VER" ] || { echo "não achei o __version__ no fio/__init__.py do último commit" >&2; exit 1; }
NOME="fio-$VER-linux"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/$NOME" dist
# só o que está no git (nada de rascunho local), sem os testes e as notas de desenvolvimento
git archive --format=tar HEAD bin fio ui instalar.sh README.md | tar -x -C "$TMP/$NOME"
echo "$VER" > "$TMP/$NOME/VERSAO"
chmod +x "$TMP/$NOME/instalar.sh" "$TMP/$NOME/bin/fio" "$TMP/$NOME/bin/fio-slack"
tar -C "$TMP" --owner=0 --group=0 --sort=name -czf "dist/$NOME.tar.gz" "$NOME"
(cd dist && sha256sum "$NOME.tar.gz" > "$NOME.tar.gz.sha256")
echo "dist/$NOME.tar.gz ($(du -h "dist/$NOME.tar.gz" | cut -f1))"
