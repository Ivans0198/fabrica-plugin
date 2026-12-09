#!/usr/bin/env bash
# La ficha de una corrida de worker (fase 7: medir). Uso, desde la raíz del
# proyecto:
#   run-card.sh <issue> <salida del worker> <inicio epoch> <fin epoch>
#
# Lee el resultado de `claude -p --output-format json`
# (.claude/worktrees/impl-N.json), el contador del Stop gate del worktree y
# las llamadas a los revisores en el registro de la sesión. Escribe
# .factory/runs/<N>-<inicio>.json y comenta la corrida en la issue.
# Nunca falla: medir no puede tumbar el lote.
#
# En la nube: RUN_CARD_RESULT=<execution_file de claude-code-action> (un
# arreglo con todos los mensajes y el resultado al final) y
# RUN_CARD_WORKTREE=. (el checkout es la rama de la issue).
set -uo pipefail

n="$1" exit_code="$2" start="$3" end="$4"
wt="${RUN_CARD_WORKTREE:-.claude/worktrees/impl-$n}"
result="${RUN_CARD_RESULT:-.claude/worktrees/impl-$n.json}"

# El resultado del worker: el JSON de claude -p, o el último "result" del
# execution_file de la nube. Un corte por límite de uso o un proceso muerto
# deja texto o nada.
json='{}' transcript=""
if jq -e 'type == "object" and .type == "result"' "$result" >/dev/null 2>&1; then
  json=$(cat "$result")
elif jq -e 'type == "array"' "$result" >/dev/null 2>&1; then
  json=$(jq -c '[.[] | select(.type? == "result")] | last // {}' "$result")
  transcript=$(jq -c '.[]' "$result")
fi
session=$(jq -r '.session_id // empty' <<<"$json")

gate=$(tr -dc '0-9' < "$wt/.factory/state/stop-gate-count" 2>/dev/null)
gate=${gate:-0}

# Rondas de cada revisor: cada vez que el worker lo llamó en esta sesión.
# Local: el registro de la sesión. Nube: los mensajes del execution_file.
code_reviews=0 ui_reviews=0
if [ -z "$transcript" ] && [ -n "$session" ]; then
  sess_file=$(ls -t "$HOME"/.claude/projects/*worktrees-impl-"$n"/"$session".jsonl 2>/dev/null | head -1)
  [ -z "$sess_file" ] || transcript=$(cat "$sess_file")
fi
if [ -n "$transcript" ]; then
  read -r code_reviews ui_reviews < <(jq -Rr 'fromjson? | select(.type? == "assistant")
      | .message.content[]? | select(.type == "tool_use")
      | .input.subagent_type? // empty' <<<"$transcript" 2>/dev/null \
    | awk '/code-reviewer$/ { c++ } /ui-reviewer$/ { u++ } END { print c + 0, u + 0 }')
fi

pr=$(gh pr list --head "impl-$n" --state all --json number --jq '.[0].number // empty' 2>/dev/null | tr -dc '0-9')
labels=$(gh issue view "$n" --json labels -q '.labels[].name' 2>/dev/null)
if printf '%s\n' "$labels" | grep -qx needs-human; then
  outcome=needs-human
elif [ -n "$pr" ]; then
  outcome=pr
else
  outcome=sin-pr
fi

minutes=$(( (end - start + 30) / 60 ))
mkdir -p .factory/runs
file=".factory/runs/$n-$start.json"
jq -n --argjson r "$json" \
  --argjson issue "$n" --argjson exit "$exit_code" \
  --argjson start "$start" --argjson end "$end" --argjson minutes "$minutes" \
  --argjson gate "$gate" --argjson code "$code_reviews" --argjson ui "$ui_reviews" \
  --arg outcome "$outcome" --arg pr "$pr" --arg model "${WORKER_MODEL:-}" '{
    issue: $issue,
    startedAt: ($start | todate),
    finishedAt: ($end | todate),
    minutes: $minutes,
    exit: $exit,
    model: (if $model == "" then null else $model end),
    costUsd: ($r.total_cost_usd // null),
    turns: ($r.num_turns // null),
    sessionId: ($r.session_id // null),
    gateBlocks: $gate,
    reviews: { code: $code, ui: $ui },
    outcome: $outcome,
    pr: (if $pr == "" then null else ($pr | tonumber) end)
  }' > "$file" || { echo "⚠ No pude escribir la ficha de la corrida de #$n" >&2; exit 0; }

# El comentario: una línea que se lee sin abrir la ficha.
summary=$(jq -r '[
    "\(.minutes) min",
    (if .costUsd == null then empty
     else (.costUsd * 100 | round) as $c
       | "\($c / 100 | floor).\($c % 100 | tostring | if length < 2 then "0" + . else . end) USD"
     end),
    (if .turns == null then empty else "\(.turns) turnos" end),
    "gate \(.gateBlocks)",
    "code-reviewer \(.reviews.code)",
    "ui-reviewer \(.reviews.ui)",
    (if .pr != null then "PR #\(.pr)" elif .outcome == "needs-human" then "needs-human" else "sin PR" end)
  ] | join(" · ")' "$file")
echo "📊 #$n: $summary"
printf '📊 **Corrida del worker:** %s\n' "$summary" \
  | gh issue comment "$n" --body-file - >/dev/null 2>&1 \
  || echo "⚠ No pude comentar la corrida en #$n" >&2
exit 0
