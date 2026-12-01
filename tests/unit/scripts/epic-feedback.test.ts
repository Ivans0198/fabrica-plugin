import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

/**
 * En E2 y E3 de truckconnect-mobile la misma corrección se pidió una y otra
 * vez en PRs seguidos de la misma épica (capturas de la parte de abajo de la
 * pantalla, leer el job android, el PR en el idioma del proyecto): cada
 * worker empieza sin saber lo que se le pidió al anterior.
 * fabrica-epic-feedback N imprime los comentarios de los PRs ya mergeados de
 * las issues de la misma spec, para que el worker los lea antes de empezar.
 */

const EPIC_FEEDBACK = pluginFile("scripts/epic-feedback.sh");
const TIMEOUT = 20_000;
const DIR = "specs/84-ordenes-run-activo";

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(args: string[], env: NodeJS.ProcessEnv): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [EPIC_FEEDBACK, ...args], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

function marker(dir: string): string {
  return `Cuerpo.\n\n<!-- fabrica-spec: dir=${dir} story=US3 phase=story tasks=T036 -->\n`;
}

describe("fabrica-epic-feedback", () => {
  let dir = "";

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = "";
  });

  /**
   * Un gh de mentira: la issue N tiene FAKE_BODY; las issues cerradas de la
   * épica son FAKE_CLOSED; el PR mergeado de impl-M es 100+M y sus
   * comentarios salen de FAKE_COMMENTS_<P>. Anota cada llamada en calls.log.
   */
  async function prepare(): Promise<{ env: NodeJS.ProcessEnv; log: string }> {
    dir = await mkdtemp(path.join(tmpdir(), "epic-feedback-"));
    const binDir = path.join(dir, "stub-bin");
    const log = path.join(dir, "calls.log");
    await mkdir(binDir);
    await writeFile(
      path.join(binDir, "gh"),
      `#!/usr/bin/env bash
echo "$*" >> "${log}"
case "$1 $2" in
  "issue view") printf '%s' "\${FAKE_BODY:-}" ;;
  "issue list") printf '%s\\n' \${FAKE_CLOSED:-} ;;
  "pr list")
    for a in "$@"; do case "$a" in impl-*) m=\${a#impl-}; echo $((100 + m)) ;; esac; done ;;
  "pr view")
    var="FAKE_COMMENTS_$3"; printf '%s' "\${!var:-}" ;;
esac
`,
    );
    await chmod(path.join(binDir, "gh"), 0o755);
    const env = { ...process.env, PATH: `${binDir}:${process.env.PATH}` };
    return { env, log };
  }

  it(
    "imprime los comentarios de los PRs mergeados de la misma épica",
    async () => {
      const { env } = await prepare();
      env.FAKE_BODY = marker(DIR);
      env.FAKE_CLOSED = "89 90 91";
      env.FAKE_COMMENTS_189 =
        "Las capturas solo cubren el viewport: agrega una desplazada.";
      env.FAKE_COMMENTS_190 = "La descripción del PR va en español.";
      env.FAKE_COMMENTS_191 = "";

      const { code, stdout, stderr } = await run(["92"], env);

      expect(code, stderr).toBe(0);
      expect(stdout).toContain("PR #189 (issue #89)");
      expect(stdout).toContain("agrega una desplazada");
      expect(stdout).toContain("PR #190 (issue #90)");
      expect(stdout).toContain("va en español");
      expect(stdout).not.toContain("PR #191");
    },
    TIMEOUT,
  );

  it(
    "busca las issues cerradas por la carpeta de la spec y no se incluye a sí misma",
    async () => {
      const { env, log } = await prepare();
      env.FAKE_BODY = marker(DIR);
      env.FAKE_CLOSED = "92 89";
      env.FAKE_COMMENTS_189 = "Pedido en la #89.";
      env.FAKE_COMMENTS_192 = "No debería salir.";

      const { code, stdout } = await run(["92"], env);

      expect(code).toBe(0);
      expect(stdout).toContain("Pedido en la #89.");
      expect(stdout).not.toContain("No debería salir.");
      const calls = await import("node:fs/promises").then((fs) =>
        fs.readFile(log, "utf8"),
      );
      expect(calls).toMatch(/issue list .*--state closed/);
      expect(calls).toContain(`dir=${DIR}`);
    },
    TIMEOUT,
  );

  it(
    "sin PRs anteriores lo dice y sale con 0",
    async () => {
      const { env } = await prepare();
      env.FAKE_BODY = marker(DIR);
      env.FAKE_CLOSED = "";

      const { code, stdout } = await run(["87"], env);

      expect(code).toBe(0);
      expect(stdout).toMatch(/todavía no hay/i);
    },
    TIMEOUT,
  );

  it(
    "una issue sin marca de spec es suelta: sale con 1",
    async () => {
      const { env } = await prepare();
      env.FAKE_BODY = "Una issue escrita a mano.";

      const { code, stdout } = await run(["9"], env);

      expect(code).toBe(1);
      expect(stdout).toBe("");
    },
    TIMEOUT,
  );

  it(
    "rechaza una carpeta de spec inválida en la marca",
    async () => {
      const { env } = await prepare();
      env.FAKE_BODY = marker("../../etc");

      const { code } = await run(["9"], env);

      expect(code).toBe(2);
    },
    TIMEOUT,
  );

  it("sin número muestra el uso y sale con 64", async () => {
    const { env } = await prepare();
    const { code, stderr } = await run([], env);
    expect(code).toBe(64);
    expect(stderr).toMatch(/epic-feedback|fabrica-epic-feedback/);
  });
});
