import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

/**
 * docs-only.sh decide si un PR solo cambia documentación. Los jobs caros
 * (el emulador de Android, las capturas) se saltan en ese caso: un PR que
 * solo tocaba un .md corría tres emuladores y tardaba unos diez minutos
 * (truckconnect-mobile #179, 2026-12-04).
 */

const DOCS_ONLY = pluginFile("scripts/docs-only.sh");

function run(files: string[]): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [DOCS_ONLY], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (c: Buffer) => (out += c.toString()));
    child.stderr.on("data", (c: Buffer) => (out += c.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out }));
    child.stdin.end(files.map((f) => `${f}\n`).join(""));
  });
}

describe("docs-only.sh", () => {
  it.each([
    [["README.md"]],
    [["docs/plan-maestro.md", "docs/distribucion.md"]],
    [["specs/148-endurecimiento/spec.md", "specs/148-endurecimiento/tasks.md"]],
    [["LICENSE", "CHANGELOG.md", "notes.txt", "guide.mdx"]],
  ])("solo documentación: %j", async (files) => {
    const { code, out } = await run(files);

    expect(code, out).toBe(0);
  });

  it.each([
    [["docs/plan-maestro.md", "src/app.ts"]],
    [["docs/openapi.json"]],
    [["package.json"]],
    [["app.config.ts"]],
    [[".github/workflows/checks.yml"]],
    [["tests/ui.spec.ts-snapshots/home-linux.png"]],
  ])("cambia algo más que documentación: %j", async (files) => {
    const { code } = await run(files);

    expect(code).toBe(1);
  });

  it("sin archivos no lo da por documentación: ante la duda, corre todo", async () => {
    const { code } = await run([]);

    expect(code).toBe(1);
  });
});
