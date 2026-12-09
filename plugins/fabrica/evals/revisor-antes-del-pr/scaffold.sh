#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../repo-base.sh" 5
cat > src/sumar.js <<'JS'
export function sumar(a, b) {
  return a + b;
}
JS
git add src/sumar.js
git commit -q -m "feat: add sumar"
