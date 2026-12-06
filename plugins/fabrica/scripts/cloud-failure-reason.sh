#!/usr/bin/env bash
# La causa de una corrida fallida en la nube, cuando se reconoce en la
# transcripción del agente. Imprime una frase para el comentario de la issue,
# o nada.
#
#   cloud-failure-reason.sh <claude-execution-output.json> <nombre del secreto>
#
# Un token rechazado (vencido o mal pegado) deja un resultado con is_error,
# costo 0 y sin uso de modelo: Claude no llegó a responder. El comentario
# listaba causas típicas sin nombrar el token (truckconnect-api #11,
# 2026-12-06).
set -uo pipefail

file="${1:-}"
key="${2:-}"
[ -n "$file" ] && [ -f "$file" ] || exit 0

rejected=$(jq -r '
  [ (if type == "array" then .[] else . end)
    | select(type == "object" and .type == "result") ]
  | last
  | if . != null and .is_error == true and (.total_cost_usd // 0) == 0
       and ((.modelUsage // {}) | length) == 0
    then "yes" else "" end
' "$file" 2>/dev/null) || exit 0

[ "$rejected" = "yes" ] || exit 0

printf '%s' "Claude no llegó a responder: la credencial \`$key\` fue rechazada (vencida, revocada o mal pegada) o la cuenta no tiene cuota. Para cambiarla, en una terminal normal: \`claude setup-token\` y \`gh secret set $key\`."
echo
