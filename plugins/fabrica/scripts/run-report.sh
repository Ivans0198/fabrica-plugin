#!/usr/bin/env bash
# Resume las fichas de los workers (.factory/runs/*.json): por issue, cuántas
# corridas, minutos, costo y en qué quedó su PR. Un PR mergeado cuenta "sin
# cambios humanos" si ningún commit posterior al fin de su último worker es de
# una persona; los commits de bots (la línea base visual aceptada) no cuentan.
#
# Uso: fabrica-runs [carpeta-de-fichas]   (por defecto .factory/runs)
#
# Las fichas son locales: las corridas en la nube dejan su 📊 en la issue,
# no un archivo aquí.
set -euo pipefail

DIR="${1:-.factory/runs}"
shopt -s nullglob
files=("$DIR"/*.json)
if [ ${#files[@]} -eq 0 ]; then
  echo "No hay fichas en $DIR. Las deja fabrica-backlog al terminar cada worker."
  exit 0
fi

usd() { LC_NUMERIC=C printf "%.2f" "$1"; }

groups=$(jq -s '
  group_by(.issue)
  | map({
      issue: .[0].issue,
      runs: length,
      minutes: (map(.minutes // 0) | add),
      cost: (map(.costUsd // 0) | add),
      finishedAt: (map(.finishedAt // "") | max),
      needsHuman: any(.[]; .outcome == "needs-human"),
      pr: (sort_by(.finishedAt) | map(.pr) | map(select(. != null)) | last)
    })
  | sort_by(.issue)' "${files[@]}")

merged=0
clean=0
decided=0
total_cost=0

while IFS= read -r g; do
  issue=$(jq -r .issue <<<"$g")
  runs=$(jq -r .runs <<<"$g")
  minutes=$(jq -r .minutes <<<"$g")
  cost=$(jq -r .cost <<<"$g")
  finished=$(jq -r .finishedAt <<<"$g")
  pr=$(jq -r '.pr // empty' <<<"$g")
  flag=""
  [ "$(jq -r .needsHuman <<<"$g")" = true ] && flag=" · pasó por needs-human"
  total_cost=$(jq -n --argjson a "$total_cost" --argjson b "$cost" '$a + $b')

  label="1 corrida"
  [ "$runs" -gt 1 ] && label="$runs corridas"
  head="#$issue · $label · $minutes min · $(usd "$cost") USD"

  if [ -z "$pr" ]; then
    echo "$head · sin PR"
    continue
  fi

  if ! view=$(gh pr view "$pr" --json state,commits 2>/dev/null); then
    echo "$head · PR #$pr · no se pudo leer"
    continue
  fi
  state=$(jq -r .state <<<"$view")
  case "$state" in
    MERGED) ;;
    OPEN)
      echo "$head · PR #$pr · abierto"
      continue
      ;;
    *)
      echo "$head · PR #$pr · cerrado sin mergear"
      continue
      ;;
  esac

  merged=$((merged + 1))
  [ -n "$flag" ] && decided=$((decided + 1))
  human=$(jq -r --arg t "$finished" '
    .commits[]
    | select(.committedDate > $t)
    | select(any(.authors[]; (.login // "") | test("\\[bot\\]$|^github-actions$")) | not)
    | .messageHeadline' <<<"$view")
  if [ -z "$human" ]; then
    clean=$((clean + 1))
    echo "$head · PR #$pr · mergeado sin cambios humanos$flag"
  else
    n=$(grep -c . <<<"$human")
    word="commit humano"
    [ "$n" -gt 1 ] && word="commits humanos"
    echo "$head · PR #$pr · mergeado con $n $word después del worker$flag:"
    sed 's/^/    - /' <<<"$human"
  fi
done < <(jq -c '.[]' <<<"$groups")

echo
pct=""
[ "$merged" -gt 0 ] && pct=" ($((clean * 100 / merged)) %)"
echo "$clean de $merged PRs mergeados sin cambios humanos$pct."
echo "PRs mergeados que pasaron por needs-human: $decided."
echo "Costo total: $(usd "$total_cost") USD."
