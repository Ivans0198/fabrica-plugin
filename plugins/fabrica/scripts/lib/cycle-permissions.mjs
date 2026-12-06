// Las reglas de un .claude/settings.json que frenan el ciclo de un worker.
// Un proyecto que ya existía puede traer `ask` para `git commit` o
// `git push`: en la sesión los aprueba la persona, pero un worker sin
// supervisión (fabrica-backlog, la nube) no tiene a quién preguntar y se
// queda sin commit ni push (truckconnect-api, 2026-12-06).
//
//   node cycle-permissions.mjs <settings.json>
//
// Imprime una línea por regla, "ask<TAB>regla" o "deny<TAB>regla". Calla si
// el archivo no existe. Sale con 1 si no es JSON.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Lo que corre un worker en cada issue, con argumentos de ejemplo.
export const CYCLE_COMMANDS = [
  "git worktree add .claude/worktrees/impl-12 -b impl-12 origin/main",
  "git add src/app.ts",
  "git commit -m 'fix(app): keep the total in cents'",
  "git push -u origin impl-12",
  "gh pr create --fill",
];

const KINDS = ["ask", "deny"];

function globToRegex(pattern) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped.replace(/\*/g, ".*")}$`);
}

// La regla toca el comando: Bash a secas, prefijo con ":*", comodín "*"
// (un " *" final también vale sin argumentos) o el comando exacto.
export function matches(rule, command) {
  if (rule === "Bash") return true;
  const inner = /^Bash\((.*)\)$/s.exec(rule)?.[1];
  if (inner === undefined) return false;
  if (inner.endsWith(":*")) return command.startsWith(inner.slice(0, -2));
  if (!inner.includes("*")) return command === inner;
  if (globToRegex(inner).test(command)) return true;
  return inner.endsWith(" *") && command === inner.slice(0, -2);
}

export function blockingRules(settings) {
  const found = [];
  for (const kind of KINDS) {
    const list = settings.permissions?.[kind];
    if (!Array.isArray(list)) continue;
    for (const rule of list) {
      if (typeof rule !== "string") continue;
      if (CYCLE_COMMANDS.some((command) => matches(rule, command)))
        found.push({ kind, rule });
    }
  }
  return found;
}

function main([file]) {
  if (!file || !existsSync(file)) return;
  let settings;
  try {
    settings = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch (error) {
    throw new Error(`${file} no es JSON válido: ${error.message}`);
  }
  for (const { kind, rule } of blockingRules(settings ?? {}))
    console.log(`${kind}\t${rule}`);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`❌ ${error.message}`);
    process.exit(1);
  }
}
