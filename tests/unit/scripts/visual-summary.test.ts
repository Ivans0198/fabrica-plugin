import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

/**
 * El worker declaraba a mano qué capturas cambiaban y se olvidaba de la
 * mitad (truckconnect-mobile #98 y #102). visual-summary.sh lee lo que
 * Playwright dejó en test-results/ y separa las capturas nuevas (sin línea
 * base) de las que cambiaron (con diff), una vez cada una aunque haya
 * reintentos. Lo escribe en el resumen del job y en el log, de donde el
 * worker y la persona que acepta lo leen.
 */

const VISUAL_SUMMARY = pluginFile("scripts/visual-summary.sh");
const TIMEOUT = 20_000;

function run(
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [VISUAL_SUMMARY], {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout }));
  });
}

describe("visual-summary", () => {
  let dir = "";

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = "";
  });

  async function touch(relative: string): Promise<void> {
    await mkdir(path.dirname(path.join(dir, relative)), { recursive: true });
    await writeFile(path.join(dir, relative), "png");
  }

  it(
    "separa las capturas nuevas de las que cambiaron, una vez cada una",
    async () => {
      dir = await mkdtemp(path.join(tmpdir(), "visual-summary-"));
      // Nueva: solo -actual. Con reintento, aparece dos veces.
      await touch(
        "test-results/pod-confirm-a/pod-confirm-retry-phone-actual.png",
      );
      await touch(
        "test-results/pod-confirm-a-retry1/pod-confirm-retry-phone-actual.png",
      );
      // Cambiada: -actual, -expected y -diff.
      await touch("test-results/home-b/home-phone-actual.png");
      await touch("test-results/home-b/home-phone-expected.png");
      await touch("test-results/home-b/home-phone-diff.png");
      const summary = path.join(dir, "summary.md");

      const { code, stdout } = await run(dir, {
        ...process.env,
        GITHUB_STEP_SUMMARY: summary,
      });

      expect(code).toBe(0);
      const text = await readFile(summary, "utf8");
      for (const out of [text, stdout]) {
        expect(out).toMatch(/Nuevas \(1\)[\s\S]*pod-confirm-retry-phone/);
        expect(out).toMatch(/Cambiaron \(1\)[\s\S]*home-phone/);
        expect(out.match(/pod-confirm-retry-phone/g)).toHaveLength(1);
      }
    },
    TIMEOUT,
  );

  it(
    "sin capturas no escribe nada y sale con 0",
    async () => {
      dir = await mkdtemp(path.join(tmpdir(), "visual-summary-"));
      const summary = path.join(dir, "summary.md");

      const { code } = await run(dir, {
        ...process.env,
        GITHUB_STEP_SUMMARY: summary,
      });

      expect(code).toBe(0);
      await expect(readFile(summary, "utf8")).rejects.toThrow();
    },
    TIMEOUT,
  );
});
