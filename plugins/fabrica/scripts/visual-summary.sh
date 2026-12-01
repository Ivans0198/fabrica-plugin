#!/usr/bin/env bash
# Qué capturas son nuevas y cuáles cambiaron, desde lo que Playwright dejó en
# test-results/. Lo corre el job compare de visual-baselines.yml cuando falla.
#
#   visual-summary.sh
#
# Nueva: hay -actual.png sin -diff.png (no había línea base). Cambió: hay
# -diff.png. Cada captura sale una sola vez aunque Playwright la haya
# reintentado. Escribe la lista en el log y, si existe GITHUB_STEP_SUMMARY, en
# el resumen del job: de ahí la leen el worker y la persona que acepta, en vez
# de que el PR la declare a mano.

set -euo pipefail

results="${1:-test-results}"
[ -d "$results" ] || exit 0

new=() changed=()
while IFS= read -r actual; do
  name=$(basename "$actual" -actual.png)
  if [ -f "${actual%-actual.png}-diff.png" ]; then
    changed+=("$name")
  else
    new+=("$name")
  fi
done < <(find "$results" -type f -name '*-actual.png' | sort)

[ "${#new[@]}" -gt 0 ] || [ "${#changed[@]}" -gt 0 ] || exit 0

# Un reintento deja la misma captura en otra carpeta; si alguna vez tuvo
# diff, cuenta como cambiada.
dedupe() { printf '%s\n' "$@" | sort -u; }
changed_list=$( [ "${#changed[@]}" -gt 0 ] && dedupe "${changed[@]}" || true)
new_list=$( [ "${#new[@]}" -gt 0 ] && dedupe "${new[@]}" || true)
if [ -n "$changed_list" ] && [ -n "$new_list" ]; then
  new_list=$(comm -23 <(printf '%s\n' "$new_list") <(printf '%s\n' "$changed_list"))
fi

count() { [ -n "$1" ] && printf '%s\n' "$1" | wc -l | tr -d ' ' || echo 0; }
section() {
  local title="$1" list="$2"
  [ -n "$list" ] || return 0
  echo "### $title ($(count "$list"))"
  echo
  printf '%s\n' "$list" | sed 's/^/- `/; s/$/`/'
  echo
}

summary=$(
  echo "## Capturas para revisar"
  echo
  echo "Mira cada una en el artefacto \`visual-diff\` antes de aceptarlas con \`visual-baselines.yml\`."
  echo
  section "Nuevas" "$new_list"
  section "Cambiaron" "$changed_list"
)

printf '%s\n' "$summary"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  printf '%s\n' "$summary" >> "$GITHUB_STEP_SUMMARY"
fi
