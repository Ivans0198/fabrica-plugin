import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PLUGIN_ROOT } from "../../support/plugin-paths";
import {
  blockingRules,
  matches,
} from "../../../plugins/fabrica/scripts/lib/cycle-permissions.mjs";

const LIB = path.join(PLUGIN_ROOT, "scripts/lib/cycle-permissions.mjs");

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

describe("matches", () => {
  it("entiende el prefijo con :*", () => {
    expect(matches("Bash(git commit:*)", "git commit -m 'fix: x'")).toBe(true);
    expect(matches("Bash(git push:*)", "git push -u origin impl-12")).toBe(
      true,
    );
    expect(matches("Bash(git push:*)", "git status")).toBe(false);
  });

  it("entiende el comodín *, también sin argumentos al final", () => {
    expect(matches("Bash(git commit *)", "git commit -m x")).toBe(true);
    expect(matches("Bash(gh pr *)", "gh pr create --fill")).toBe(true);
    expect(
      matches("Bash(git push * --force *)", "git push -u origin impl-12"),
    ).toBe(false);
  });

  it("una regla exacta solo toca ese comando", () => {
    expect(matches("Bash(git push)", "git push -u origin impl-12")).toBe(false);
    expect(
      matches("Bash(git push --force)", "git push -u origin impl-12"),
    ).toBe(false);
  });

  it("Bash a secas o Bash(*) tocan todo", () => {
    expect(matches("Bash", "git commit -m x")).toBe(true);
    expect(matches("Bash(*)", "git commit -m x")).toBe(true);
  });

  it("no confunde otras herramientas", () => {
    expect(matches("Read(**/.env)", "git commit -m x")).toBe(false);
  });
});

describe("blockingRules", () => {
  it("encuentra las reglas ask y deny que frenan el ciclo de un worker", () => {
    const found = blockingRules({
      permissions: {
        ask: ["Bash(git commit:*)", "Bash(git push:*)", "Bash(docker:*)"],
        deny: ["Bash(gh pr create:*)", "Bash(git push --force:*)"],
      },
    });

    expect(found).toEqual([
      { kind: "ask", rule: "Bash(git commit:*)" },
      { kind: "ask", rule: "Bash(git push:*)" },
      { kind: "deny", rule: "Bash(gh pr create:*)" },
    ]);
  });

  it("las reglas que trae la plantilla de la fábrica no frenan nada", async () => {
    const { readFileSync } = await import("node:fs");
    const template = JSON.parse(
      readFileSync(
        path.join(PLUGIN_ROOT, "templates/.claude/settings.json"),
        "utf8",
      ),
    );

    expect(blockingRules(template)).toEqual([]);
  });

  it("sin permisos no hay nada que avisar", () => {
    expect(blockingRules({})).toEqual([]);
  });
});

describe("cycle-permissions.mjs como comando", () => {
  function run(settings: string | null) {
    const dir = mkdtempSync(path.join(tmpdir(), "cycle-perms-"));
    temps.push(dir);
    const file = path.join(dir, "settings.json");
    if (settings !== null) writeFileSync(file, settings);
    return spawnSync("node", [LIB, file], { encoding: "utf8" });
  }

  it("imprime una línea por regla: tipo y regla", () => {
    const result = run(
      JSON.stringify({ permissions: { ask: ["Bash(git commit:*)"] } }),
    );

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe("ask\tBash(git commit:*)\n");
  });

  it("calla si el archivo no existe", () => {
    const result = run(null);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe("");
  });

  it("falla si el archivo no es JSON", () => {
    const result = run("{ no");

    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/no es JSON/);
  });
});
