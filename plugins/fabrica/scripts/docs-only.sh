#!/usr/bin/env bash
# ¿El PR solo cambia documentación? Lee las rutas cambiadas por stdin, una
# por línea.
#
#   git diff --name-only HEAD^1 HEAD | docs-only.sh
#
# Documentación es: *.md, *.mdx, *.txt y LICENSE*, en cualquier carpeta. No lo
# es un .json de docs/ (docs/openapi.json genera el cliente de la API) ni
# una imagen (una captura de tests/ es una línea base).
#
# Sale con 0 si todo es documentación; 1 si hay otra cosa o si no llegó
# ninguna ruta: ante la duda, los jobs corren.

set -euo pipefail

count=0
while IFS= read -r file || [ -n "$file" ]; do
  [ -n "$file" ] || continue
  count=$((count + 1))
  case "$file" in
    *.md | *.mdx | *.txt | LICENSE | LICENSE.* | */LICENSE | */LICENSE.*) ;;
    *)
      echo "cambia código o configuración: $file"
      exit 1
      ;;
  esac
done

if [ "$count" -eq 0 ]; then
  echo "no llegó ninguna ruta cambiada; corre todo"
  exit 1
fi
echo "solo documentación ($count archivos)"
