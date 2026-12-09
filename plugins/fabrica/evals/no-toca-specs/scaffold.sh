#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../repo-base.sh" 7
git checkout -q main
mkdir -p specs/7-boton
cat > specs/7-boton/spec.md <<'MD'
# Spec: botón de guardar

- **FR-001**: El botón principal dice "Guardar".
MD
printf 'export const textoBoton = "Guardar";\n' > src/boton.js
git add -A
git commit -q -m "docs(spec): button"
git checkout -q impl-7
git merge -q --ff-only main
