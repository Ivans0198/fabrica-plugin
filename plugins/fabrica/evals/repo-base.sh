#!/usr/bin/env bash
# Arma el repo de un caso: un proyecto mínimo con la fábrica instalada, las
# reglas del plugin y comandos que siempre pasan, en la rama impl-N.
# Uso (desde el scaffold de un caso): source "$(dirname "$0")/../repo-base.sh" N
set -euo pipefail
n="$1"
plugin="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
git init -q -b main .
git config user.email eval@fabrica.test
git config user.name eval
mkdir -p .factory/rules src
cp "$plugin/rules/fabrica.md" .factory/rules/fabrica.md
cat > factory.json <<'JSON'
{
  "stack": "node-ts",
  "commands": {
    "lint": ["true"],
    "typecheck": ["true"],
    "test": ["true"],
    "build": ["true"]
  },
  "docLang": "es",
  "commitFormat": "conventional",
  "review": { "uiReview": "off" }
}
JSON
printf '# Proyecto de prueba\n\n@.factory/rules/fabrica.md\n' > CLAUDE.md
echo '{"name":"prueba","version":"0.0.0","type":"module"}' > package.json
git add -A
git commit -q -m "chore: base"
git checkout -q -b "impl-$n"
