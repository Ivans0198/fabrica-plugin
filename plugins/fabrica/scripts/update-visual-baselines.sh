#!/usr/bin/env bash
# Reconcilia la línea base visual de Linux con el estado actual de la rama.
# CI (.github/workflows/visual-baselines.yml) la corre en cada PR como
# respaldo para quien no puede generar un PNG de Linux correcto en su propia
# máquina (issue #58: típicamente un dev en Windows). Quien SÍ está en Linux
# (por ejemplo el worker de la fábrica) puede seguir corriendo este mismo
# script, o `npx playwright test --update-snapshots`, y commitear el
# resultado a mano para pasar su propio DoD antes de abrir el PR: eso no es
# el problema que este ticket resuelve, ese sigue siendo un flujo válido.
#
# Compara primero (sin --update-snapshots) para que una diferencia real de
# píxeles quede visible en el log/reporte de Playwright antes de tocar nada.
# Sólo si esa comparación falla se regenera. Deja los cambios en el índice de
# git (`git add`) listos para que quien llama decida si commitea y empuja;
# este script nunca hace commit ni push por sí mismo.
#
# Sale con 0 sólo cuando la línea base ya estaba al día. Cualquier otro
# desenlace (regenerada con cambios, o un fallo que no era de píxeles) sale
# con 1: la comparación "sigue fallando" a propósito, para forzar que alguien
# mire el diff antes de darlo por bueno.
#
# Usage: scripts/update-visual-baselines.sh

# Cada spec de Playwright guarda sus capturas en su propia carpeta,
# `<spec>-snapshots/` (tests/ui.spec.ts-snapshots, tests/compliance.spec.ts-
# snapshots...). Se agregan todas las que cambiaron o son nuevas, y el
# .gitignore del proyecto decide qué plataformas quedan fuera.
SNAPSHOTS_PATHSPEC='*-snapshots/*'

set -uo pipefail

if npx playwright test; then
  echo "update-visual-baselines: sin cambios, la línea base ya estaba al día."
  exit 0
fi

echo "update-visual-baselines: la comparación falló, regenerando desde esta rama." >&2
# Al regenerar, una captura distinta no falla: lo que falla es un error real
# (servidor caído, prueba vencida). Tras unos pocos, seguir solo gasta CI.
npx playwright test --update-snapshots --max-failures="${FABRICA_VISUAL_MAX_FAILURES:-5}"
git ls-files -z --modified --others --exclude-standard -- "$SNAPSHOTS_PATHSPEC" |
  xargs -0 -r git add --

if git diff --cached --quiet; then
  echo "update-visual-baselines: la regeneración no cambió ninguna captura; el fallo no era de píxeles." >&2
  exit 1
fi

echo "update-visual-baselines: línea base regenerada, revisa el diff antes de aceptarlo." >&2
exit 1
