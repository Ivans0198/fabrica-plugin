#!/usr/bin/env bash
# UserPromptSubmit: repite en una línea el idioma de factory.json → docLang con
# cada mensaje de la persona. La regla está en rules/fabrica.md, pero en una
# sesión larga se diluye (truckconnect-admin respondió con voseo y en inglés
# con docLang "es"). Nunca bloquea.

[ -t 0 ] && exit 0
command -v jq >/dev/null 2>&1 || exit 0
input=$(cat)
cwd=$(printf '%s' "$input" | jq -r '.cwd // empty' 2>/dev/null)
[ -n "$cwd" ] && [ -d "$cwd" ] && cd "$cwd"
root=$(git rev-parse --show-toplevel 2>/dev/null) || root=.
lang=$(jq -r '.docLang // empty' "$root/factory.json" 2>/dev/null) || exit 0

case "$lang" in
  es) msg="Idioma (factory.json → docLang: es): responde a la persona y escribe issues, PRs y comentarios en español neutro con tú (\"quieres\", \"decide\"), nunca vos (\"querés\", \"decidí\"). Los commits siguen en inglés." ;;
  en) msg="Language (factory.json → docLang: en): reply to the person and write issues, PRs and comments in English." ;;
  *) exit 0 ;;
esac

jq -n --arg m "$msg" '{hookSpecificOutput: {hookEventName: "UserPromptSubmit", additionalContext: $m}}'
