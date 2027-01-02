#!/usr/bin/env bash
# Publica la demo con los pasos de factory.json → demo y espera a que
# responda. Uso: fabrica-demo-deploy
#
#   "demo": {
#     "url": "https://demo.ejemplo.com",
#     "healthPath": "/health",
#     "envFile": ".demo.env",
#     "steps": [["pnpm", "build"], ["pnpm", "prisma", "migrate", "deploy"],
#               ["pnpm", "seed:demo"], ["fly", "deploy"]]
#   }
#
# Cada paso es un comando como los de `commands`: una lista, sin shell. Van en
# orden y el primero que falla para todo. El seed va siempre: tiene que poder
# correr dos veces sin duplicar nada. envFile (opcional) trae los secretos de
# la demo, una línea CLAVE=valor cada una; solo se carga si git lo ignora.
set -euo pipefail

die() { echo "❌ $*" >&2; exit 1; }
command -v jq >/dev/null || die "Falta 'jq'"

ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || die "No estás dentro de un repo git."
cd "$ROOT"
[ -f factory.json ] || die "No hay factory.json en $ROOT."

DEMO=$(jq -c '.demo // empty' factory.json)
[ -n "$DEMO" ] || die "factory.json no tiene demo. Agrega \"demo\": {\"steps\": [[...], ...], \"url\": \"...\"} con los pasos del deploy (build, migrar, seed, reiniciar)."
jq -e '(.steps | type == "array" and length > 0)
  and all(.steps[]; type == "array" and length > 0
    and all(.[]; type == "string" and length > 0 and (test("[\r\n]") | not)))' \
  <<< "$DEMO" > /dev/null \
  || die "factory.json → demo.steps tiene que ser una lista de comandos, cada uno una lista de textos sin saltos de línea."

ENV_FILE=$(jq -r '.envFile // empty' <<< "$DEMO")
if [ -n "$ENV_FILE" ]; then
  [ -f "$ENV_FILE" ] || die "No existe $ENV_FILE (factory.json → demo.envFile)."
  git check-ignore -q "$ENV_FILE" \
    || die "$ENV_FILE no está en .gitignore. Trae los secretos de la demo: agrégalo a .gitignore antes de usarlo."
  # Se lee línea por línea, sin ejecutar nada: el archivo trae valores, no código.
  while IFS= read -r line || [ -n "$line" ]; do
    line=${line%$'\r'}
    [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
    [[ "$line" =~ ^(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] \
      || die "$ENV_FILE tiene una línea que no es CLAVE=valor."
    key=${BASH_REMATCH[2]}
    value=${BASH_REMATCH[3]}
    if [[ "$value" =~ ^\'(.*)\'$ || "$value" =~ ^\"(.*)\"$ ]]; then value=${BASH_REMATCH[1]}; fi
    export "$key=$value"
  done < "$ENV_FILE"
  echo "🔑 Variables de $ENV_FILE cargadas."
fi

total=$(jq '.steps | length' <<< "$DEMO")
for ((i = 0; i < total; i++)); do
  mapfile -t argv < <(jq -r ".steps[$i][]" <<< "$DEMO")
  echo "→ Paso $((i + 1)) de $total: ${argv[*]}"
  "${argv[@]}" < /dev/null || die "Falló el paso $((i + 1)) (${argv[*]}). La demo puede haber quedado a medias: arréglalo y vuelve a correr fabrica-demo-deploy."
done

URL=$(jq -r '.url // empty' <<< "$DEMO")
if [ -z "$URL" ]; then
  echo "✓ Pasos listos. Sin demo.url en factory.json, no compruebo que responda."
  exit 0
fi
CHECK="${URL%/}$(jq -r '.healthPath // ""' <<< "$DEMO")"
WAIT=${FABRICA_DEMO_WAIT:-120}
deadline=$((SECONDS + WAIT))
code=000
while :; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$CHECK" 2>/dev/null || true)
  [[ "$code" =~ ^[23] ]] && break
  [ "$SECONDS" -lt "$deadline" ] || die "La demo no respondió bien en ${WAIT}s ($CHECK → HTTP $code)."
  sleep 2
done
echo "✓ Demo al día en $URL ($(git rev-parse --short HEAD))."
