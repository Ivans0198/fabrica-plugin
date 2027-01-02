#!/usr/bin/env bash
# Deja en el índice solo las capturas que alguien revisó.
#
# update-visual-baselines.sh regenera y agrega todo lo que cambió, también
# capturas que no salieron en el visual-diff que la persona miró (admin #92 a
# #95: capturas de teléfono corridas 16 px entraron sin que nadie las viera).
# Este script recibe la carpeta de ese artefacto y, de lo que está en el
# índice bajo `*-snapshots/`, se queda solo con lo revisado:
#
# - revisada: tiene un `<nombre>-actual.png` en el artefacto; su línea base es
#   `<nombre>-<proyecto>-<plataforma>.png`, con el proyecto sacado del nombre
#   de la carpeta (`...-chromium` o `...-chromium-retry1`);
# - sin revisar y ya en la rama: vuelve a como está en HEAD;
# - sin revisar y nueva: se borra.
#
# Lo descartado se lista en stderr. Si un nombre de proyecto lleva guiones el
# emparejamiento falla y la captura se descarta: el compare siguiente lo
# muestra, nunca entra algo sin revisar.
#
# Usage: scripts/keep-reviewed-baselines.sh <carpeta-del-visual-diff>

set -euo pipefail

DIFF_DIR="${1:?usage: keep-reviewed-baselines.sh <carpeta-del-visual-diff>}"

# Nombres de línea base revisados, sin la plataforma: "<nombre>-<proyecto>".
reviewed=$(
  find "$DIFF_DIR" -type f -name '*-actual.png' 2>/dev/null | while IFS= read -r f; do
    folder=$(basename "$(dirname "$f")" | sed -E 's/-retry[0-9]+$//')
    project=${folder##*-}
    name=$(basename "$f" -actual.png)
    printf '%s-%s\n' "$name" "$project"
  done | sort -u
)

if [ -z "$reviewed" ]; then
  echo "keep-reviewed-baselines: el visual-diff de $DIFF_DIR no trae ninguna captura (*-actual.png); no acepto nada." >&2
  exit 1
fi

discarded=0
while IFS= read -r -d '' path; do
  base=$(basename "$path" .png)
  stem=${base%-*}   # sin la plataforma (linux, darwin, win32)
  if printf '%s\n' "$reviewed" | grep -qxF -- "$stem"; then
    continue
  fi
  if git cat-file -e "HEAD:$path" 2>/dev/null; then
    git restore --staged --worktree --source=HEAD -- "$path"
  else
    git rm -q --cached -- "$path"
    rm -f -- "$path"
  fi
  echo "keep-reviewed-baselines: descarto $path (no estaba en el visual-diff revisado)" >&2
  discarded=$((discarded + 1))
done < <(git diff --cached --name-only -z --diff-filter=AM -- '*-snapshots/*')

kept=$(git diff --cached --name-only -- '*-snapshots/*' | wc -l | tr -d ' ')
echo "keep-reviewed-baselines: acepto $kept captura(s) revisada(s), descarto $discarded."
