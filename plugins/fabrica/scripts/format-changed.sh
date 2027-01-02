#!/usr/bin/env bash
# Pasa las reglas de factory.json → format por todo lo que la rama cambió
# respecto de la base: lo commiteado, lo que está sin commitear y lo nuevo.
#
# El hook de formato solo ve los archivos que se editan con Edit o Write. Lo
# que cambia por Bash, por un generador o al resolver un merge queda como
# salió, y dos ramas de la misma épica terminaban chocando por un conflicto
# solo de formato (imports en una línea o en varias). Córrelo antes de cada
# commit y después de traer la base.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/factory-config.sh
source "$HERE/lib/factory-config.sh"

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
export CLAUDE_PROJECT_DIR="$ROOT"

BASE=$(factory_read_value baseBranch)
BASE=${BASE:-main}
FROM=$(git merge-base "origin/$BASE" HEAD 2>/dev/null || true)

{
  [ -n "$FROM" ] && git diff --name-only --diff-filter=d "$FROM" HEAD
  git diff --name-only --diff-filter=d HEAD
  git ls-files --others --exclude-standard
} | sort -u > "${TMPDIR:-/tmp}/fabrica-format.$$"
trap 'rm -f "${TMPDIR:-/tmp}/fabrica-format.$$"' EXIT

changed=()
while IFS= read -r file; do
  [ -f "$file" ] || continue
  before=$(git hash-object "$file")
  jq -cn --arg f "$ROOT/$file" '{tool_name: "Edit", tool_input: {file_path: $f}}' \
    | bash "$HERE/../hooks/post-edit-lint.sh"
  [ "$(git hash-object "$file")" = "$before" ] || changed+=("$file")
done < "${TMPDIR:-/tmp}/fabrica-format.$$"

if [ "${#changed[@]}" -eq 0 ]; then
  echo "✓ Formato al día en lo que cambió la rama."
else
  echo "✎ Formateé ${#changed[@]} archivo(s); commitea el cambio:"
  printf '  %s\n' "${changed[@]}"
fi
