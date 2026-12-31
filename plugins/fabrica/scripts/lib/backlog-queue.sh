#!/usr/bin/env bash
# Funciones de la cola de issues: elegibilidad, bloqueos, reclamo, worktree y
# contabilidad. Las usan process-backlog.sh (los workers headless) y los
# comandos de bin/ de la sesión interactiva, para que las garantías no
# dependan de que el modelo se acuerde.
#
# Se carga con `source`, después de factory-config.sh. Espera definidas:
# SCRIPT_DIR (la carpeta scripts/ del plugin), PLUGIN_ROOT, ME, ONLY_LABEL,
# ONLY_MINE y ONLY_ISSUE.

# Lo que el worker necesita ver en su worktree. El worktree sale de
# origin/<base> (o del último commit, sin remoto), así que un cambio sin
# commitear o sin subir no le llega: por ejemplo, el enabledPlugins que
# `claude plugin install --scope project` escribe en settings.json.
WORKER_SETUP_PATHS=(CLAUDE.md factory.json .claude/settings.json .factory/version .factory/manifest.json .factory/rules)

base_branch() {
  local base
  base=$(factory_read_value baseBranch 2>/dev/null)
  base="${base:-main}"
  [[ "$base" =~ ^[A-Za-z0-9._/-]+$ ]] || base=main
  printf '%s\n' "$base"
}

# La referencia de la que saldrá el worktree: origin/<base> si existe.
worker_base_ref() {
  local base
  base=$(base_branch)
  if git rev-parse --verify -q "origin/$base" > /dev/null; then echo "origin/$base"; else echo HEAD; fi
}

# Un .json con el mismo contenido en otro orden o con otro formato le llega
# igual al worker: no cuenta. `claude plugin install --scope project`
# reescribe settings.json así.
same_json() {  # ref, file
  local base
  base=$(git show "$1:$2" 2>/dev/null | jq -S . 2>/dev/null) || return 1
  [ -n "$base" ] && [ "$base" = "$(jq -S . "$2" 2>/dev/null)" ]
}

uncommitted_setup() {
  local ref file
  ref=$(worker_base_ref)
  {
    { git diff --name-only "$ref" -- "${WORKER_SETUP_PATHS[@]}" 2>/dev/null || true; } | tr -d '\r' \
      | while IFS= read -r file; do
          case "$file" in *.json) [ -f "$file" ] && same_json "$ref" "$file" && continue ;; esac
          printf '%s\n' "$file"
        done
    git ls-files --others --exclude-standard -- "${WORKER_SETUP_PATHS[@]}" 2>/dev/null || true
  } | tr -d '\r' | sort -u
}


# Un worker `claude -p` carga el plugin solo si está instalado y habilitado
# para el proyecto, y si no lo está corre sin Stop gate ni revisores sin
# avisar. Se comprueba antes de lanzar ninguno.
# El worktree de una issue sale de origin/<base>: lo que no esté commiteado
# y subido ahí no le llega. Falla y dice qué hacer si la configuración de la
# fábrica de esta copia no coincide con la base.
check_setup_on_base() {
  local pending ref behind
  if ! git fetch -q origin "$(base_branch)" 2>/dev/null && git remote get-url origin > /dev/null 2>&1; then
    echo "⚠ No pude traer origin/$(base_branch): comparo con la copia que hay en esta máquina, que puede estar vieja." >&2
  fi
  ref=$(worker_base_ref)
  pending=$(uncommitted_setup)
  if [ -n "$pending" ]; then
    behind=0
    if [ "$ref" != HEAD ]; then
      behind=$(git rev-list --count "HEAD..$ref" -- "${WORKER_SETUP_PATHS[@]}" 2>/dev/null || echo 0)
    fi
    {
      echo "❌ Los workers parten de $ref y lo que tienes aquí no coincide:"
      sed 's/^/  /' <<< "$pending"
      if [ "${behind:-0}" -gt 0 ]; then
        echo "$ref tiene cambios que esta copia no tiene. Trae la rama base al día (git pull) y vuelve a correr la fábrica."
      elif [ "$ref" = HEAD ]; then
        echo "Haz commit de esos cambios y vuelve a correr la fábrica."
      else
        echo "Haz commit de esos cambios, súbelos a $ref y vuelve a correr la fábrica."
      fi
    } >&2
    return 1
  fi
}

check_plugin_ready() {
  bash "$SCRIPT_DIR/fabrica-setup.sh" check || return 1
  check_setup_on_base || return 1
  local want state
  want=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' \
    "$PLUGIN_ROOT/.claude-plugin/plugin.json" | head -n 1)
  state=$(claude plugin list --json 2>/dev/null | jq -r --arg want "$want" '
    [.[] | select(.id | startswith("fabrica@"))] as $p
    | [$p[] | select(.enabled)] as $on
    | if ($p | length) == 0 then "missing"
      elif ($on | length) == 0 then "disabled"
      elif any($on[]; .version == $want) then "ok"
      else "version " + ([$on[].version] | join(", ")) + "|" + $on[0].id + "|" + ($on[0].scope // "")
      end' 2>/dev/null | tr -d '\r') || state="missing"
  case "$state" in
    ok) return 0 ;;
    disabled)
      echo "❌ El plugin fabrica está instalado pero deshabilitado. Corre: claude plugin enable fabrica" >&2 ;;
    version*)
      # Sin actualizar antes el marketplace, `claude plugin update` no ve la
      # versión nueva.
      local versions id scope
      IFS='|' read -r versions id scope <<<"${state#version }"
      {
        echo "❌ El plugin fabrica instalado es $versions y este proyecto usa $want. Corre:"
        echo "  claude plugin marketplace update ${id#*@}"
        echo "  claude plugin update $id${scope:+ --scope $scope}"
        echo "Y reinicia Claude Code."
      } >&2 ;;
    *)
      echo "❌ El plugin fabrica no está instalado: los workers correrían sin Stop gate ni revisores. Corre: claude plugin install fabrica@<marketplace> --scope project" >&2 ;;
  esac
  return 1
}

# The human's control surface is the BOARD: any non-epic card sitting in
# "Todo" means "I want this worked". Reconcile that intent into the machine
# queue (labels + issue state) before picking work, so dragging a card to
# Todo genuinely re-queues it, with no manual commands needed.
reconcile_board() {
  [ -f .plan/project.json ] || return 0
  local owner number items err queued
  owner=$(jq -r .owner .plan/project.json)
  number=$(jq -r .projectNumber .plan/project.json)
  # Sin el tablero la cola sigue: las etiquetas mandan. Con set -e, un fallo
  # de gh aquí mataba fabrica-backlog sin decir nada (en el dev container, gh
  # entró sin el permiso project).
  err=$(mktemp)
  if ! items=$(gh project item-list "$number" --owner "$owner" --format json --limit 500 2>"$err"); then
    echo "⚠ No pude leer el tablero del proyecto ($(head -1 "$err")). Sigo sin él: las tarjetas que movieras a Todo no se encolan en esta corrida. Si a gh le falta el permiso: gh auth refresh -h github.com -s project" >&2
    rm -f "$err"
    return 0
  fi
  rm -f "$err"
  queued=$(mktemp)
  printf '%s\n' "$items" \
    | jq -r '.items[] | select(.status=="Todo") | select(.content.number != null) | .content.number' \
    | tr -d '\r' \
    | while read -r n; do
        local err
        err=$(mktemp)
        if ! info=$(gh issue view "$n" --json state,labels 2>"$err"); then
          echo "⚠ reconcile_board: no pude leer el issue #$n con 'gh issue view' ($(cat "$err")), lo salto" >&2
          rm -f "$err"
          continue
        fi
        rm -f "$err"
        # Las épicas no se trabajan, y una needs-decision (fabrica:audit)
        # espera a que la persona decida: moverla a Todo no la encola.
        echo "$info" | jq -e '.labels[] | select(.name=="epic" or .name=="needs-decision")' >/dev/null && continue
        state=$(echo "$info" | jq -r .state)
        if [ "$state" = "CLOSED" ]; then
          echo "↻ Board dice Todo para #$n (cerrado): reabriendo y encolando"
          gh issue reopen "$n" 2>/dev/null || true
          gh issue edit "$n" --add-label "pending" --remove-label "in-progress" --remove-label "needs-human" 2>/dev/null || true
          echo "$n" >> "$queued"
        elif echo "$info" | jq -e '.labels[] | select(.name=="needs-human")' >/dev/null; then
          echo "↻ Board dice Todo para #$n (estaba needs-human): reintentando"
          gh issue edit "$n" --add-label "pending" --remove-label "needs-human" --remove-label "in-progress" 2>/dev/null || true
          echo "$n" >> "$queued"
        elif ! echo "$info" | jq -e '.labels[] | select(.name=="pending" or .name=="in-progress")' >/dev/null; then
          echo "↻ Board dice Todo para #$n (sin label de cola): encolando"
          gh issue edit "$n" --add-label "pending" 2>/dev/null || true
          echo "$n" >> "$queued"
        fi
      done
  wait_until_queued "$queued"
  rm -f "$queued"
}

# GitHub tarda unos segundos en mostrar en gh issue list una etiqueta recién
# puesta. El reconcile encoló #22, la cola leída enseguida salió vacía y
# fabrica-backlog terminó con "Backlog empty" (truckconnect-mobile #22,
# 2026-11-27). Espera a que la cola muestre lo encolado; si no llega a
# tiempo, avisa y sigue.
wait_until_queued() {  # file with issue numbers
  [ -s "$1" ] || return 0
  local start=$SECONDS listed missing
  while :; do
    listed=$(gh issue list --limit 500 --label pending --state open \
               --json number --jq '.[].number' 2>/dev/null | tr -d '\r') || listed=""
    missing=$(grep -vxF -f <(printf '%s\n' "$listed") "$1" || true)
    [ -z "$missing" ] && return 0
    if [ $((SECONDS - start)) -ge "${FABRICA_QUEUE_WAIT:-60}" ]; then
      echo "⚠ La cola todavía no muestra $(printf '#%s ' $missing)después de encolarlas desde el tablero: quedan para la próxima corrida." >&2
      return 0
    fi
    sleep "${FABRICA_QUEUE_POLL:-2}"
  done
}

# Falla cerrada: si gh no puede leer la issue o sus bloqueos, cuenta como
# bloqueada. Con la red caída, una issue bloqueada no puede parecer libre.
is_blocked() {  # issue number -> 0 if blocked
  local n="$1"
  local labels blockers
  labels=$(gh issue view "$n" --json labels -q '.labels[].name') || return 0
  # POSIX sed (grep -oP is GNU-only: on macOS it would fail and, swallowed by
  # `|| true`, silently make every blocked issue look eligible).
  blockers=$(printf '%s\n' "$labels" | sed -n 's/^blocked-by-\([0-9][0-9]*\)$/\1/p')
  for b in $blockers; do
    state=$(gh issue view "$b" --json state -q .state)
    [ "$state" != "CLOSED" ] && return 0
  done
  return 1
}

# ready-for-dev es el carril de la nube: la persona se la pone a una issue
# para que la trabaje la nube. La nube y el local actúan como la misma
# persona, así que el reclamo por assignee no los separa, y el local llegó a
# tomar la issue de la nube. Para dársela al local, se quita la etiqueta.
# Si no se pueden leer sus etiquetas, la da por de la nube: el local no la toma.
is_cloud_lane() {  # issue number -> 0 if it belongs to the cloud
  local labels
  labels=$(gh issue view "$1" --json labels -q '.labels[].name') || return 0
  printf '%s\n' "$labels" | grep -qx 'ready-for-dev'
}

# Sale con 1 si gh no puede listar la cola: una cola ilegible no es una vacía.
next_issue() {  # -> first eligible pending issue number, or empty
  # Skips issues already assigned to someone else (their claim is respected)
  # and the ones in the cloud's lane.
  local lane=() list cloud="" blocked=""
  [ -n "$ONLY_LABEL" ] && lane=(--label "$ONLY_LABEL")
  for prio in "priority:high" "priority:medium" "priority:low" ""; do
    local pf=()
    [ -n "$prio" ] && pf=(--label "$prio")
    local jqsel=".[] | select((.assignees|length)==0 or ([.assignees[].login]|index(\"$ME\"))) | .number"
    [ -n "$ONLY_MINE" ] && jqsel=".[] | select([.assignees[].login]|index(\"$ME\")) | .number"
    if ! list=$(gh issue list --limit 500 --label pending "${lane[@]}" "${pf[@]}" --state open \
                  --json number,assignees --jq "$jqsel"); then
      echo "❌ No pude leer la cola con gh issue list (red, cuota o sesión de gh)." >&2
      return 1
    fi
    [ -n "${ONLY_ISSUE:-}" ] && list=$(printf '%s\n' "$list" | grep -x "$ONLY_ISSUE" || true)
    for n in $(printf '%s\n' "$list" | sort -n); do
      if is_cloud_lane "$n"; then cloud="$cloud #$n"; continue; fi
      if ! is_blocked "$n"; then echo "$n"; return; fi
      [[ " $blocked " == *" #$n ("* ]] || blocked="$blocked $(blocked_desc "$n")"
    done
  done
  # Con ONLY_ISSUE no se toma otra: decir por qué esa no salió.
  if [ -n "${ONLY_ISSUE:-}" ]; then
    echo "ℹ #$ONLY_ISSUE no se puede tomar: tiene que estar abierta con pending, sin bloqueos, sin ready-for-dev y sin otro assignee." >&2
  fi
  # Sin nada que tomar, decir cuáles saltó por ser de la nube: si no, la
  # persona lee "vacía" y no sabe que la issue está en otro carril
  # (truckconnect-api #13, 2026-12-06).
  if [ -n "$cloud" ]; then
    echo "ℹ En la nube (ready-for-dev):$cloud. El local no las toma; para dárselas, quita ready-for-dev." >&2
  fi
  # Tampoco decía cuáles esperaban un merge (admin #121, 2026-12-31) ni
  # cuáles estaban abiertas sin pending (admin, 2026-12-18): "vacía" con seis
  # issues listas para trabajar.
  if [ -n "$blocked" ]; then
    echo "ℹ Bloqueadas:$blocked. Salen solas cuando se cierre lo que esperan." >&2
  fi
  [ -n "${ONLY_ISSUE:-}" ] && return 0
  local outside
  outside=$(gh issue list --limit 500 --state open --json number,labels --jq \
    '.[] | select([.labels[].name] | any(. == "pending" or . == "in-progress" or . == "epic" or . == "ready-for-dev") | not) | .number' \
    2>/dev/null | sort -n | sed 's/^/#/' | tr '\n' ' ' | sed 's/ $//') || outside=""
  if [ -n "$outside" ]; then
    echo "ℹ Abiertas fuera de la cola (sin pending): $outside. Para encolar una: fabrica-task-status N Todo." >&2
  fi
}

# "#N (espera #a #b)": qué issues abiertas bloquean a N.
blocked_desc() {  # issue number
  local n="$1" labels waits
  labels=$(gh issue view "$n" --json labels -q '.labels[].name' 2>/dev/null) || labels=""
  waits=$(open_blockers "$labels" | sed 's/^/#/' | tr '\n' ' ' | sed 's/ $//')
  printf '#%s (espera %s)' "$n" "${waits:-?}"
}

# Labels an issue needs-human, unassigns it, moves its board card to Blocked
# and posts a comment. Shared by every path that gives up on a ticket, so the
# bookkeeping (label + assignee + board + comment) never drifts apart between
# them.
flag_needs_human() {  # issue number, comment body
  local n="$1" body="$2"
  gh issue edit "$n" --add-label "needs-human" --remove-label "in-progress" || true
  [ -n "${ME:-}" ] && gh issue edit "$n" --remove-assignee "@me" 2>/dev/null || true
  bash "$SCRIPT_DIR/task-status.sh" "$n" "Blocked" 2>/dev/null || true
  gh issue comment "$n" --body "$body" || true
}

# True if an open or merged PR of this repo, from `impl-N` or
# `worktree-impl-N` (both coexist, #62), declares "Closes #N" in its body,
# OR if `gh` itself could not be asked (rate limit, transient network error):
# a worker that already shipped a PR must never be flagged needs-human just
# because the check that would have proven it failed.
pr_declares_closes() {  # issue number
  local n="$1" count
  # La lista de PRs, no la búsqueda: el índice de búsqueda de GitHub tarda
  # unos segundos en ver un PR recién abierto, y justo ahí se pregunta. Los
  # 100 más recientes alcanzan: el PR que importa es el que se acaba de abrir.
  # Solo un PR de este repo, abierto o mergeado, desde la rama de la issue
  # (impl-N o worktree-impl-N): uno de un fork, uno cerrado sin mergear o el
  # de otra rama no la entregan.
  if ! count=$(gh pr list --state all --limit 100 --json body,headRefName,isCrossRepository,state \
      --jq "[.[] | select(.isCrossRepository | not) | select(.state != \"CLOSED\")
             | select(.headRefName | test(\"^(worktree-)?impl-$n\$\"))
             | select((.body // \"\") | test(\"(?i)\\\\b(close[sd]?|fix(e[sd])?|resolve[sd]?) #$n\\\\b\"))] | length" 2>/dev/null); then
    echo "⚠ no pude comprobar si #$n ya tiene PR (falla de gh); no lo marco needs-human por si acaso" >&2
    return 0
  fi
  [ "${count:-0}" != "0" ]
}

# Lo que se pidió en el PR abierto de impl-N después de su último commit:
# comentarios, revisiones y comentarios en el código, sin los de bots. Una
# issue devuelta a la cola con su PR abierto no está hecha, y el worker que
# solo veía el PR paraba diciendo que sí (truckconnect-mobile #16,
# 2026-11-26). No imprime nada si no hay PR, si no hay nada nuevo o si gh
# falla.
pr_feedback() {  # issue number
  local n="$1" pr view inline
  pr=$(gh pr list --state open --head "impl-$n" --json number --jq '.[0].number // empty' 2>/dev/null) || return 0
  [[ "$pr" =~ ^[0-9]+$ ]] || return 0
  view=$(gh pr view "$pr" --json commits,comments,reviews 2>/dev/null) || return 0
  inline=$(gh api "repos/{owner}/{repo}/pulls/$pr/comments" 2>/dev/null) || inline='[]'
  jq -r --arg pr "$pr" --argjson inline "${inline:-[]}" '
    def bot: test("\\[bot\\]$|^(github-actions|claude|app/.*)$");
    ([.commits[]?.committedDate] | max // "") as $since
    | [ (.comments[]? | {at: .createdAt, who: .author.login, where: "", text: .body}),
        (.reviews[]? | select((.body // "") != "")
          | {at: .submittedAt, who: .author.login, where: " (revisión)", text: .body}),
        ($inline[]? | {at: .created_at, who: .user.login,
          where: " en \(.path):\(.line // .original_line // "?")", text: .body}) ]
    | map(select(.at > $since and ((.who // "") | bot | not)))
    | sort_by(.at)
    | if length == 0 then empty else
        "📝 El PR #\($pr) tiene pedidos posteriores a su último commit: la issue no está hecha.",
        "Atiéndelos en esta rama, súbelos, vuelve a pasar el revisor y responde en el PR.",
        "",
        (.[] | "— \(.who)\(.where):\n\(.text)\n")
      end' <<<"$view" 2>/dev/null || true
}

# Lo que una persona pidió en la issue después del último commit de impl-N.
# Una issue retomada de needs-human sin PR solo tiene ahí el pedido
# (truckconnect-mobile #158). Sin rama impl-N la issue es nueva: su cuerpo ya
# es el pedido. No cuenta a los bots ni los avisos de la fábrica (empiezan
# con 🤖).
issue_feedback() {  # issue number
  local n="$1" since view ref
  for ref in "impl-$n" "origin/impl-$n"; do
    since=$(TZ=UTC git log -1 --format=%cd --date=format-local:%Y-%m-%dT%H:%M:%SZ "$ref" 2>/dev/null) && break
  done
  [ -n "$since" ] || return 0
  view=$(gh issue view "$n" --json comments 2>/dev/null) || return 0
  jq -r --arg n "$n" --arg since "$since" '
    def bot: test("\\[bot\\]$|^(github-actions|claude|app/.*)$");
    [ .comments[]?
      | select(.createdAt > $since
          and ((.author.login // "") | bot | not)
          and ((.body // "") | startswith("🤖") | not)) ]
    | sort_by(.createdAt)
    | if length == 0 then empty else
        "📝 La issue #\($n) tiene pedidos posteriores al último commit de impl-\($n): atiéndelos antes de dar la issue por hecha.",
        "",
        (.[] | "— \(.author.login):\n\(.body)\n")
      end' <<<"$view" 2>/dev/null || true
}

# Mergea el PR abierto de impl-N cuando pasan sus checks, solo si la issue
# tiene la etiqueta auto-merge. Lo llaman fabrica-backlog y la nube después
# del agente, nunca el worker: hooks/worker-guard.sh le bloquea `gh pr merge`.
#
# No usa `gh pr merge --auto`: sin branch protection no hay checks
# obligatorios, y --auto mergeaba al instante, antes de que terminaran
# (fabrica-prueba #37, 2026-11-23). Espera los checks él mismo, hasta
# FABRICA_AUTOMERGE_WAIT segundos, y exige que la rama tenga lo último de la
# base: así lo que entra es justo lo que verificaron.
#
# Sale con 0 si mergeó, 2 sin la etiqueta y 1 si no mergeó (y lo comenta en
# la issue).
automerge_issue() {  # issue number
  local n="$1" labels pr base head behind
  if [ "${FABRICA_WORKER:-}" = 1 ]; then
    echo "❌ Un worker no pone el auto-merge: lo pone fabrica-backlog o la nube al terminar." >&2
    return 1
  fi
  labels=$(gh issue view "$n" --json labels -q '.labels[].name') || { echo "❌ No pude leer #$n con gh." >&2; return 1; }
  printf '%s\n' "$labels" | grep -qx auto-merge || { echo "#$n no tiene la etiqueta auto-merge." >&2; return 2; }
  pr=$(gh pr list --head "impl-$n" --state open --json number -q '.[0].number' 2>/dev/null)
  if [ -z "$pr" ]; then
    echo "❌ #$n no tiene un PR abierto desde impl-$n." >&2
    return 1
  fi
  echo "⏳ Esperando los checks del PR #$pr para mergearlo..." >&2
  automerge_wait_checks "$pr" || { automerge_refuse "$n" "$pr" "$AUTOMERGE_WHY"; return 1; }
  if ! automerge_checks_untouched "$pr"; then
    automerge_refuse "$n" "$pr" "$AUTOMERGE_WHY"
    return 1
  fi
  read -r base head < <(gh pr view "$pr" --json baseRefName,headRefOid -q '.baseRefName + " " + .headRefOid')
  behind=$(gh api "repos/{owner}/{repo}/compare/$base...$head" -q .behind_by 2>/dev/null)
  if [ "${behind:-x}" != 0 ]; then
    automerge_refuse "$n" "$pr" "la rama no tiene lo último de $base, así que sus checks no verificaron lo que entraría"
    return 1
  fi
  if ! AUTOMERGE_WHY=$(gh pr ready "$pr" 2>&1 && gh pr merge "$pr" --squash 2>&1); then
    automerge_refuse "$n" "$pr" "$AUTOMERGE_WHY"
    return 1
  fi
  echo "✅ PR #$pr mergeado: sus checks pasaron."
}

# Espera a que terminen los checks del PR. 0 si todos pasan; si no, 1 y el
# motivo en AUTOMERGE_WHY. Los lee como JSON: el código de salida de
# `gh pr checks` es 1 tanto para un check rojo como para un error al leerlos
# (sin `checks: read`, en la nube, fabrica-prueba #39), y esos no son lo
# mismo. Un PR recién abierto puede no tener checks todavía, o solo los
# saltados de otro push: eso cuenta como pendiente hasta el plazo.
automerge_wait_checks() {  # PR number
  local pr="$1" out state prev="" deadline=$((SECONDS + ${FABRICA_AUTOMERGE_WAIT:-1800}))
  while :; do
    out=$(gh pr checks "$pr" --json bucket 2>&1)
    if state=$(printf '%s' "$out" | jq -r '
        [.[].bucket] as $b
        | [$b[] | select(. != "skipping")] as $run
        | if ($run | length) == 0 then "none"
          elif any($b[]; . == "fail" or . == "cancel") then "fail"
          elif any($b[]; . == "pending") then "pending"
          else "pass:\($b | length)" end' 2>/dev/null); then
      :
    elif printf '%s' "$out" | grep -q "no checks reported"; then
      state=none
    else
      AUTOMERGE_WHY="no pude leer sus checks ($(printf '%s' "$out" | head -n 3 | tr '\n' ' '))"
      return 1
    fi
    case "$state" in
      pass:*)
        # Un verde vale si se repite con los mismos checks: un PR recién
        # abierto muestra primero los que ya existían (un job saltado de
        # otro push) y los suyos aparecen segundos después
        # (truckconnect-api #30, 2026-12-07).
        [ "$state" = "$prev" ] && return 0
        prev="$state"
        AUTOMERGE_WHY="sus checks no terminaron en ${FABRICA_AUTOMERGE_WAIT:-1800} s"
        sleep "${FABRICA_CHECKS_SETTLE:-30}"
        continue ;;
      fail) AUTOMERGE_WHY="un check falló"; return 1 ;;
      pending) AUTOMERGE_WHY="sus checks no terminaron en ${FABRICA_AUTOMERGE_WAIT:-1800} s" ;;
      none) AUTOMERGE_WHY="el PR no tiene checks: sin ellos no hay nada que confirme que está en verde" ;;
    esac
    prev=""
    [ "$SECONDS" -lt "$deadline" ] || return 1
    sleep "${FABRICA_AUTOMERGE_INTERVAL:-20}"
  done
}

# El gate y la CI corren los scripts de package.json y la config de los tests
# de la rama misma: un worker que los debilita ("test": "exit 0", un it.skip,
# un test borrado) los deja en verde (revisión del 2026-11-26). Un PR así no
# se mergea sin que lo mire una persona. 0 si el diff no toca nada de eso; si
# toca, 1 y lo que encontró en AUTOMERGE_WHY.
automerge_checks_untouched() {  # PR number
  local diff found
  if ! diff=$(gh pr diff "$1" 2>&1); then
    AUTOMERGE_WHY="no pude leer su diff ($(printf '%s' "$diff" | head -n 2 | tr '\n' ' '))"
    return 1
  fi
  found=$(printf '%s\n' "$diff" | awk '
    /^diff --git / { file = $4; sub(/^b\//, "", file); next }
    /^deleted file mode/ {
      if (file ~ /(^|\/)(tests?|__tests__|e2e|\.maestro)\/|\.(test|spec)\.[cm]?[jt]sx?$/) print file " (test borrado)"
      next
    }
    /^(\+\+\+|---) / { next }
    /^[+-]/ {
      if (file ~ /(^|\/)package\.json$/ && $0 ~ /"(test|lint|typecheck|build|e2e)[^"]*"[[:space:]]*:/) print file " (script de los checks)"
      else if (file ~ /(^|\/)(jest|vitest|playwright|eslint)\.config\.[cm]?[jt]s$|(^|\/)\.eslintrc|(^|\/)tsconfig[^\/]*\.json$|(^|\/)factory\.json$/) print file " (configuración de los checks)"
      else if ($0 ~ /^\+/ && $0 ~ /\.(skip|only)\(|(^|[^A-Za-z])x(it|describe|test)\(/) print file " (test saltado)"
    }' | sort -u)
  [ -z "$found" ] && return 0
  AUTOMERGE_WHY="toca lo que decide si los checks pasan: $(printf '%s' "$found" | paste -sd, - | sed 's/,/, /g')"
  return 1
}

automerge_refuse() {  # issue number, PR number, reason
  gh issue comment "$1" --body "🤖 **No mergeé el PR #$2 con auto-merge**: $3. Revísalo y mergéalo a mano si está bien." || true
  echo "❌ No mergeé el PR #$2: $3" >&2
}

# Single source of truth for where a worker's branch/worktree lives, so the
# path template only needs to change in one place if the naming convention
# does (see #62, which is expected to touch it).
worktree_dir_for() {  # issue number
  echo ".claude/worktrees/impl-$1"
}

# Creates (or reuses) the worktree for a ticket, always on branch `impl-N`.
# `claude --worktree NAME` cannot be trusted for this: it prefixes whatever
# name it's given with `worktree-`, which is exactly how #62 happened
# (`impl-N` documented, `worktree-impl-N` pushed). Deciding the branch name
# here, with plain git, means the worker never has to get it right on its
# own. Idempotent: a worktree left over from a previous run of the same
# ticket is reused as-is, never given a second branch.
ensure_worker_worktree() {  # issue number
  local n="$1" wt_dir branch base
  wt_dir=$(worktree_dir_for "$n")
  branch="impl-$n"
  if [ -d "$wt_dir" ]; then
    worktree_registered "$wt_dir" && return 0
    repair_worker_worktree "$wt_dir" "$branch"
    return
  fi
  if git show-ref --verify --quiet "refs/heads/$branch"; then
    git worktree add "$wt_dir" "$branch"
    return
  fi
  # A new branch starts from the latest origin/<base>, not from the local
  # HEAD: a spec merged since the last pull must be in the worker's tree.
  base=$(base_branch)
  git fetch -q origin "$base" 2>/dev/null \
    || echo "⚠ no pude traer origin/$base; el worktree parte de lo que hay en esta copia" >&2
  if git rev-parse --verify -q "origin/$base" > /dev/null; then
    # --no-track: impl-N must not follow origin/<base>, or a bare `git push`
    # could land on the base branch.
    git worktree add --no-track -b "$branch" "$wt_dir" "origin/$base"
  else
    git worktree add -b "$branch" "$wt_dir"
  fi
}

# Un worktree sano es la raíz de su propio checkout. Si perdió su registro en
# .git/worktrees/, git falla dentro de la carpeta; si perdió su archivo .git,
# git sube hasta el checkout principal, que la contiene.
worktree_registered() {  # worktree dir
  local top
  top=$(git -C "$1" rev-parse --show-toplevel 2>/dev/null) || return 1
  [ "$(cd "$top" && pwd -P)" = "$(cd "$1" && pwd -P)" ]
}

# La carpeta de un worktree sin registro (truckconnect-mobile impl-129,
# impl-131 e impl-157): el worker corría sin el plugin, porque Claude Code no
# encontraba el proyecto principal. `git worktree repair` arregla rutas, pero
# no recrea un registro borrado. Entonces registra la rama de nuevo sin
# checkout, le pasa el .git nuevo a la carpeta vieja y rehace el índice desde
# el último commit: los cambios sin commit quedan como estaban.
repair_worker_worktree() {  # worktree dir, branch
  local wt_dir="$1" branch="$2" lost
  git worktree repair "$wt_dir" > /dev/null 2>&1 || true
  worktree_registered "$wt_dir" && return 0
  echo "⚠ El worktree $wt_dir perdió su registro de git; lo vuelvo a registrar en la rama $branch." >&2
  if ! git show-ref --verify --quiet "refs/heads/$branch"; then
    echo "❌ No existe la rama $branch: no puedo registrar $wt_dir. Revisa la carpeta a mano." >&2
    return 1
  fi
  lost="$wt_dir.sin-registro"
  rm -rf "$lost"
  mv "$wt_dir" "$lost"
  if ! git worktree add -q --no-checkout "$wt_dir" "$branch" >&2; then
    rm -rf "$wt_dir"
    mv "$lost" "$wt_dir"
    echo "❌ No pude registrar $wt_dir en la rama $branch. Revisa la carpeta a mano." >&2
    return 1
  fi
  rm -rf "$lost/.git"
  mv "$wt_dir/.git" "$lost/.git"
  rmdir "$wt_dir"
  mv "$lost" "$wt_dir"
  git -C "$wt_dir" reset -q
  worktree_registered "$wt_dir"
}

# Un worktree nuevo no trae las dependencias (node_modules y parecidos están
# ignorados por git): sin ellas fallan los tests, y el worker gastaba tiempo
# en descubrirlo. Corre commands.install dentro del worktree. Si no hay o
# falla, avisa y sigue: el reclamo ya está hecho.
install_worktree_deps() {  # issue number
  local wt_dir status
  wt_dir=$(worktree_dir_for "$1")
  factory_read_command install && status=0 || status=$?
  [ "$status" -eq 3 ] && return 0
  if [ "$status" -ne 0 ]; then
    echo "⚠ no hay commands.install en factory.json; instala las dependencias en $wt_dir a mano" >&2
    return 0
  fi
  echo "Instalando dependencias en $wt_dir (commands.install)…" >&2
  if ! (cd "$wt_dir" && "${FACTORY_CMD[@]}" < /dev/null) >&2; then
    echo "⚠ commands.install falló en $wt_dir; córrelo ahí (fabrica-cmd install) antes de los tests" >&2
  fi
  return 0
}

# Reclama la issue por assignee y la vuelve a leer: si otra persona (un
# compañero, la nube) ganó la carrera, suelta el reclamo.
# Devuelve 0 si la issue es nuestra y 2 si es de otro. Sin usuario de gh (ME
# vacío, como con el token de la App en la nube) no hay reclamo por assignee
# posible y la da por nuestra, salvo que ya esté en curso.
#
# La nube y el local actúan como la misma cuenta, y dos corridas locales
# también: el assignee no las separa. Una issue en in-progress ya la está
# trabajando alguien, así que tampoco se toma (2). Si no se puede leer o
# asignar, sale con 1.
claim_issue() {  # issue number
  local n="$1" others labels
  if ! labels=$(gh issue view "$n" --json labels -q '.labels[].name' 2>/dev/null); then
    echo "❌ No pude leer #$n con gh." >&2
    return 1
  fi
  if printf '%s\n' "$labels" | grep -qx in-progress; then
    echo "#$n ya está en curso. Si nadie la está trabajando, devuélvela a la cola con fabrica-release $n --pending." >&2
    return 2
  fi
  [ -n "${ME:-}" ] || return 0
  # En la nube, el token de la App no puede asignar, y no hace falta:
  # fabrica-eligible ya se la asignó a quien puso ready-for-dev.
  [ "${GITHUB_ACTIONS:-}" = true ] && return 0
  if ! gh issue edit "$n" --add-assignee "@me" 2>/dev/null; then
    echo "❌ No pude asignarme #$n con gh." >&2
    return 1
  fi
  others=$(gh issue view "$n" --json assignees --jq "[.assignees[].login] | map(select(. != \"$ME\")) | length" 2>/dev/null || echo 0)
  if [ "${others:-0}" -gt 0 ]; then
    gh issue edit "$n" --remove-assignee "@me" 2>/dev/null || true
    return 2
  fi
  return 0
}

# Contabilidad determinista al empezar una issue: no depende de que el modelo
# se acuerde.
mark_in_progress() {  # issue number
  gh issue edit "$1" --add-label "in-progress" --remove-label "pending" 2>/dev/null || true
  bash "$SCRIPT_DIR/task-status.sh" "$1" "In Progress" 2>/dev/null || true
}

# Los archivos sin seguimiento no viajan a los worktrees: se copian los .env
# locales (ignorados por git, se quedan en esta máquina) para que los tests de
# integración y las migraciones corran contra los servicios de verdad. Los que
# git sigue, como .env.example, ya viajan solos.
copy_env_files() {  # issue number
  local wt_dir envf
  wt_dir=$(worktree_dir_for "$1")
  [ -d "$wt_dir" ] || return 0
  # Con bypassPermissions nadie ve un `cat .env`, y la red de GitHub está
  # abierta: un texto en la issue podía sacar los secretos en un comentario
  # (revisión del 2026-11-26). Los tests usan mocks o un .env.test commiteado.
  if [ "${PERMISSION_MODE:-}" = bypassPermissions ] && [ "${FABRICA_COPY_ENV:-}" != 1 ]; then
    for envf in .env .env.*; do
      [ -f "$envf" ] && ! git ls-files --error-unmatch "$envf" >/dev/null 2>&1 || continue
      echo "  🔒 no copio $envf al worktree de #$1: con bypassPermissions los secretos no entran al worker. Si un test los necesita de verdad, FABRICA_COPY_ENV=1." >&2
    done
    return 0
  fi
  for envf in .env .env.*; do
    [ -f "$envf" ] || continue
    git ls-files --error-unmatch "$envf" >/dev/null 2>&1 && continue
    if [ ! -f "$wt_dir/$envf" ]; then
      cp "$envf" "$wt_dir/$envf"
      echo "  🔑 $envf copiado al worktree de #$1" >&2
    fi
  done
}

# Una issue que se retoma no hereda los intentos del Stop gate de la corrida
# anterior: el contador y el rastro de rendición viven en el worktree.
reset_gate_state() {  # issue number
  local wt_dir
  wt_dir=$(worktree_dir_for "$1")
  rm -f "$wt_dir/.factory/state/stop-gate-count" "$wt_dir/.factory/gate-gave-up"
}

# Devuelve la issue a la cola: pending, sin assignee y la tarjeta en Todo.
release_to_queue() {  # issue number
  gh issue edit "$1" --add-label pending --remove-label in-progress 2>/dev/null || true
  [ -n "${ME:-}" ] && gh issue edit "$1" --remove-assignee "@me" 2>/dev/null || true
  bash "$SCRIPT_DIR/task-status.sh" "$1" "Todo" 2>/dev/null || true
}

# En un checkout desechable (el runner de GitHub Actions) la issue se trabaja
# en la rama impl-N del mismo checkout, sin worktree: allá no hay
# EnterWorktree y nadie más usa esa copia. Retoma la rama si ya existe, local o
# en origin; si no, la crea desde origin/<base> sin seguirla, igual que
# ensure_worker_worktree.
ensure_branch_in_place() {  # issue number
  local branch="impl-$1" base
  if git show-ref --verify --quiet "refs/heads/$branch"; then
    git checkout -q "$branch"
    return
  fi
  if git fetch -q origin "$branch" 2>/dev/null; then
    git checkout -q -b "$branch" "origin/$branch"
    return
  fi
  base=$(base_branch)
  git fetch -q origin "$base" 2>/dev/null || true
  if git rev-parse --verify -q "origin/$base" > /dev/null; then
    git checkout -q --no-track -b "$branch" "origin/$base"
  else
    git checkout -q -b "$branch"
  fi
}

# Borra los worktrees de las issues ya cerradas. Uno con cambios sin
# commitear se deja y se avisa: `git worktree remove` sin --force se niega
# solo, y los archivos ignorados (node_modules, los .env copiados) no cuentan.
# La rama local se borra solo si ya está en la base; un PR mergeado con
# squash la deja afuera, y entonces se avisa en vez de borrar trabajo.
# Con "dry-run" como argumento solo lista. Imprime en stdout lo que borra.
# ¿La rama impl-N entró con un PR mergeado con squash? El squash deja en la
# base un commit nuevo, así que la rama no es ancestro. Cuenta solo si la
# punta local es la que el PR tenía al mergearse: un commit posterior se
# perdería.
merged_by_squash() {  # issue number
  local n="$1" oid
  oid=$(gh pr list --head "impl-$n" --state merged --json headRefName,headRefOid,state \
    --jq "[.[] | select(.state == \"MERGED\" and .headRefName == \"impl-$n\")][0].headRefOid // empty" \
    2>/dev/null) || return 1
  [ -n "$oid" ] && [ "$oid" = "$(git rev-parse -q --verify "impl-$n" 2>/dev/null)" ]
}

cleanup_worktrees() {  # [dry-run]
  local dry="${1:-}" dir n state base_ref
  # El merge pasa en GitHub: sin traer la base, una rama ya mergeada parece
  # pendiente.
  git fetch -q origin "$(base_branch)" 2>/dev/null || true
  base_ref=$(worker_base_ref)
  for dir in .claude/worktrees/impl-*; do
    [ -d "$dir" ] || continue
    n="${dir##*impl-}"
    [[ "$n" =~ ^[0-9]+$ ]] || continue
    state=$(gh issue view "$n" --json state -q .state 2>/dev/null || echo "")
    [ "$state" = CLOSED ] || continue
    if [ -n "$(git -C "$dir" status --porcelain 2>/dev/null)" ]; then
      echo "⚠ impl-$n: la issue está cerrada, pero tiene cambios sin commitear. Lo dejo." >&2
      continue
    fi
    if [ "$dry" = dry-run ]; then
      echo "impl-$n (la issue #$n está cerrada)"
      continue
    fi
    if ! git worktree remove "$dir" 2>/dev/null; then
      echo "⚠ impl-$n: git no pudo borrar el worktree. Lo dejo." >&2
      continue
    fi
    rm -f "$dir.log"
    if git merge-base --is-ancestor "impl-$n" "$base_ref" 2>/dev/null \
      || merged_by_squash "$n"; then
      git branch -q -D "impl-$n" 2>/dev/null || true
      echo "impl-$n: worktree y rama borrados"
    else
      echo "impl-$n: worktree borrado; la rama queda porque no está en $base_ref ni en un PR mergeado"
    fi
  done
  prune_own_worktrees
}

# `git worktree prune` borra el registro de todo worktree cuya carpeta no ve.
# El dev container ve el proyecto en otra ruta (/workspaces/<nombre>), así
# que desde el host sus worktrees parecen huérfanos y al revés: podarlos
# rompía el que el otro lado estaba usando (truckconnect-mobile #9,
# 2026-11-26). Solo poda si todos los huérfanos son de esta raíz.
prune_own_worktrees() {
  local root others
  root=$(pwd -P)
  others=$(git worktree list --porcelain 2>/dev/null | awk -v root="$root/" '
    /^worktree / { path = substr($0, 10) }
    /^prunable/ { if (index(path, root) != 1) print path }')
  if [ -n "$others" ]; then
    echo "⚠ No podo los registros de worktrees: estos son de otra raíz (¿el dev container?) y quizás siguen en uso:" >&2
    sed 's/^/  /' <<<"$others" >&2
    return 0
  fi
  git worktree prune 2>/dev/null || true
}

# Los números de las issues que bloquean a N y siguen abiertas, uno por línea,
# leídos de sus etiquetas. Un bloqueo cuyo estado no se puede leer cuenta como
# abierto.
open_blockers() {  # labels of the issue, one per line
  local b
  for b in $(printf '%s\n' "$1" | sed -n 's/^blocked-by-\([0-9][0-9]*\)$/\1/p'); do
    [ "$(gh issue view "$b" --json state -q .state 2>/dev/null)" != CLOSED ] && echo "$b"
  done
  return 0
}

# ¿Se puede tomar N por pedido de `actor` (quien puso ready-for-dev)? 0 si sí,
# y se la asigna, para que la nube y las sesiones locales respeten el
# reclamo; 2 si está asignada a otra persona; 3 si la bloquea una issue
# abierta. La misma regla que la cola local. También 2 si está cerrada o ya en
# curso (in-progress: la trabaja alguien, quizá la misma cuenta en local), y 1
# si gh no puede leerla.
issue_eligible_for() {  # issue number, actor
  local n="$1" actor="$2" state labels blockers others
  if ! state=$(gh issue view "$n" --json state -q .state) \
    || ! labels=$(gh issue view "$n" --json labels -q '.labels[].name'); then
    echo "❌ No pude leer #$n con gh." >&2
    return 1
  fi
  if [ "$state" = CLOSED ]; then
    echo "#$n está cerrada." >&2
    return 2
  fi
  if printf '%s\n' "$labels" | grep -qx in-progress; then
    echo "#$n ya está en curso: alguien la está trabajando." >&2
    return 2
  fi
  blockers=$(open_blockers "$labels" | sed 's/^/#/' | tr '\n' ' ')
  if [ -n "$blockers" ]; then
    echo "#$n está bloqueada por ${blockers% }: se toma cuando se cierre." >&2
    return 3
  fi
  others=$(gh issue view "$n" --json assignees --jq "[.assignees[].login] | map(select(. != \"$actor\")) | length" 2>/dev/null || echo 0)
  if [ "${others:-0}" -gt 0 ]; then
    echo "#$n está asignada a otra persona: es su reclamo." >&2
    return 2
  fi
  gh issue edit "$n" --add-assignee "$actor" >/dev/null 2>&1 || true
  return 0
}
