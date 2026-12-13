import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

/**
 * truckconnect-admin (2026-12-10 a 12): con `docLang: es` y la regla de "tú,
 * nunca vos" en rules/fabrica.md, las sesiones largas respondieron en voseo
 * ("querés", "decime") y otras veces en inglés. La regla está casi al final de
 * un archivo largo y se diluye; este hook la repite en una línea con cada
 * mensaje de la persona.
 */

const HOOK = pluginFile(".claude/hooks/language-reminder.sh");

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function project(factory: object | null): string {
  const root = mkdtempSync(path.join(tmpdir(), "language-reminder-"));
  temps.push(root);
  spawnSync("git", ["init", "-q"], { cwd: root });
  if (factory)
    writeFileSync(path.join(root, "factory.json"), JSON.stringify(factory));
  return root;
}

function hook(cwd: string) {
  const r = spawnSync("bash", [HOOK], {
    cwd,
    encoding: "utf8",
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      prompt: "sigue",
      cwd,
    }),
  });
  return { code: r.status, out: r.stdout };
}

const context = (out: string) =>
  JSON.parse(out).hookSpecificOutput.additionalContext as string;

describe("language-reminder.sh", () => {
  it("con docLang es recuerda español neutro con tú y nunca vos", () => {
    const r = hook(project({ docLang: "es" }));

    expect(r.code).toBe(0);
    expect(JSON.parse(r.out).hookSpecificOutput.hookEventName).toBe(
      "UserPromptSubmit",
    );
    expect(context(r.out)).toMatch(/español neutro/);
    expect(context(r.out)).toMatch(/tú/);
    expect(context(r.out)).toMatch(/nunca vos/);
  });

  it("con docLang en pide inglés", () => {
    const r = hook(project({ docLang: "en" }));

    expect(context(r.out)).toMatch(/English/);
  });

  it("lee factory.json desde la raíz del repo aunque la sesión esté en una subcarpeta", () => {
    const root = project({ docLang: "es" });
    const sub = path.join(root, "src/app");
    mkdirSync(sub, { recursive: true });

    expect(context(hook(sub).out)).toMatch(/español neutro/);
  });

  it("sin factory.json o sin docLang no dice nada", () => {
    expect(hook(project(null)).out).toBe("");
    expect(hook(project({ stack: "node-ts" })).out).toBe("");
  });

  it("hooks.json lo corre con cada mensaje de la persona", () => {
    const hooks = JSON.parse(
      readFileSync(pluginFile(".claude/hooks/hooks.json"), "utf8"),
    );
    const commands = JSON.stringify(hooks.hooks.UserPromptSubmit ?? []);
    expect(commands).toContain("hooks/language-reminder.sh");
  });
});
