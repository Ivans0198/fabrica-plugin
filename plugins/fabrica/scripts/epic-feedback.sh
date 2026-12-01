#!/usr/bin/env bash
# Lo que se pidió en los PRs ya mergeados de la misma épica, para un worker.
#
#   epic-feedback.sh N
#
# Lee la marca fabrica-spec de la issue N (dir=specs/<N>-<nombre>), busca las
# issues cerradas con la misma carpeta, el PR mergeado de cada una (rama
# impl-M) e imprime sus comentarios. Ahí quedan las correcciones que una
# persona pidió en la épica: el worker las lee antes de empezar para no
# repetir el mismo error PR tras PR.
#
# Sale con 0 si imprimió (aunque no haya PRs anteriores); 1 si la issue no
# tiene marca (es suelta); 2 si la marca es inválida; 64 si falta el número.

set -euo pipefail

die() { echo "❌ $1" >&2; exit "${2:-1}"; }
usage() {
  echo "Uso: fabrica-epic-feedback <N>" >&2
  exit 64
}

[[ "${1:-}" =~ ^[0-9]+$ ]] || usage
n="$1"

command -v gh >/dev/null || die "Falta 'gh' (GitHub CLI). Instálalo y corre 'gh auth login'"

body=$(gh issue view "$n" --json body --jq .body) || die "No pude leer la issue #$n"
mark=$(printf '%s\n' "$body" | sed -n 's/.*<!-- fabrica-spec: \(.*\) -->.*/\1/p' | head -1)
[ -n "$mark" ] || exit 1

dir=""
for field in $mark; do
  case "$field" in
    dir=*) dir="${field#dir=}" ;;
  esac
done
# La marca viene del cuerpo de una issue, que cualquiera con acceso puede editar.
[[ "$dir" =~ ^specs/[0-9]+-[a-z0-9-]+$ ]] || die "La marca de #$n tiene una carpeta inválida: '$dir'" 2

closed=$(gh issue list --state closed --limit 100 \
  --search "\"dir=$dir\" in:body" --json number --jq '.[].number')

printed=""
for m in $closed; do
  [[ "$m" =~ ^[0-9]+$ ]] || continue
  [ "$m" = "$n" ] && continue
  pr=$(gh pr list --state merged --head "impl-$m" --json number --jq '.[0].number // empty')
  [[ "$pr" =~ ^[0-9]+$ ]] || continue
  comments=$(gh pr view "$pr" --json comments \
    --jq '.comments[] | "— " + .createdAt + "\n" + .body + "\n"')
  [ -n "${comments//[[:space:]]/}" ] || continue
  printf '## PR #%s (issue #%s)\n\n%s\n\n' "$pr" "$m" "$comments"
  printed=1
done

if [ -z "$printed" ]; then
  echo "Todavía no hay PRs mergeados con comentarios en esta épica ($dir)."
fi
