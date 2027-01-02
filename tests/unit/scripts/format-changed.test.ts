import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PLUGIN_ROOT } from "../../support/plugin-paths";

// Bitácora TruckConnect, punto 12: dos ramas de la misma épica chocaron por
// un conflicto solo de formato. El hook de formato corre en cada Edit, pero
// no sobre lo que cambia por Bash, un generador o la resolución de un merge.
// `fabrica-format` pasa las reglas de factory.json → format por todo lo que
// la rama cambió respecto de la base.
const BIN = path.join(PLUGIN_ROOT, "bin/fabrica-format");
const TIMEOUT_MS = 30_000;

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout;
}

describe("fabrica-format", () => {
  let dir = "";
  let logDir = "";

  afterEach(async () => {
    for (const d of [dir, logDir])
      if (d) await rm(d, { recursive: true, force: true });
    dir = "";
    logDir = "";
  });

  async function project(): Promise<{ log: string; remote: string }> {
    dir = await mkdtemp(path.join(tmpdir(), "fabrica-format-"));
    logDir = await mkdtemp(path.join(tmpdir(), "fabrica-format-log-"));
    const log = path.join(logDir, "calls.log");
    const recorder = path.join(logDir, "record.js");
    await writeFile(
      recorder,
      `require("fs").appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(" ") + "\\n");\n`,
    );
    const remote = path.join(logDir, "origin.git");
    git(logDir, "init", "-q", "--bare", "-b", "main", remote);
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.email", "t@example.com");
    git(dir, "config", "user.name", "t");
    await writeFile(
      path.join(dir, "factory.json"),
      JSON.stringify({
        stack: "node-ts",
        commands: {},
        format: [{ extensions: ["ts", "md"], cmd: ["node", recorder, "fmt"] }],
      }),
    );
    await writeFile(path.join(dir, "old.ts"), "x\n");
    git(dir, "add", ".");
    git(dir, "commit", "-qm", "base");
    git(dir, "remote", "add", "origin", remote);
    git(dir, "push", "-q", "origin", "main");
    git(dir, "switch", "-q", "-c", "impl-1");
    return { log, remote };
  }

  async function calls(log: string): Promise<string[]> {
    try {
      return (await readFile(log, "utf8")).trim().split("\n").sort();
    } catch {
      return [];
    }
  }

  function run(): { code: number | null; out: string } {
    const r = spawnSync("bash", [BIN], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    });
    return { code: r.status, out: r.stdout + r.stderr };
  }

  it(
    "formatea lo que la rama cambió, commiteado o no, y nada más",
    async () => {
      const { log } = await project();
      await mkdir(path.join(dir, "src"));
      await writeFile(path.join(dir, "src/committed.ts"), "a\n");
      git(dir, "add", ".");
      git(dir, "commit", "-qm", "one");
      await writeFile(path.join(dir, "src/loose.md"), "b\n");
      await writeFile(path.join(dir, "notes.txt"), "c\n");

      const { code } = run();

      expect(code).toBe(0);
      expect(await calls(log)).toEqual([
        `fmt ${path.join(dir, "src/committed.ts")}`,
        `fmt ${path.join(dir, "src/loose.md")}`,
      ]);
    },
    TIMEOUT_MS,
  );

  it(
    "no toca un archivo borrado ni lo que ya estaba en la base",
    async () => {
      const { log } = await project();
      git(dir, "rm", "-q", "old.ts");
      git(dir, "commit", "-qm", "rm");

      const { code } = run();

      expect(code).toBe(0);
      expect(await calls(log)).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    "dice qué archivos cambiaron después de formatear",
    async () => {
      dir = await mkdtemp(path.join(tmpdir(), "fabrica-format-"));
      logDir = await mkdtemp(path.join(tmpdir(), "fabrica-format-log-"));
      const rewrite = path.join(logDir, "rewrite.js");
      await writeFile(
        rewrite,
        `require("fs").writeFileSync(process.argv[2], "formateado\\n");\n`,
      );
      const remote = path.join(logDir, "origin.git");
      git(logDir, "init", "-q", "--bare", "-b", "main", remote);
      git(dir, "init", "-q", "-b", "main");
      git(dir, "config", "user.email", "t@example.com");
      git(dir, "config", "user.name", "t");
      await writeFile(
        path.join(dir, "factory.json"),
        JSON.stringify({
          stack: "node-ts",
          commands: {},
          format: [{ extensions: ["ts"], cmd: ["node", rewrite] }],
        }),
      );
      git(dir, "add", ".");
      git(dir, "commit", "-qm", "base");
      git(dir, "remote", "add", "origin", remote);
      git(dir, "push", "-q", "origin", "main");
      git(dir, "switch", "-q", "-c", "impl-1");
      await writeFile(path.join(dir, "a.ts"), "feo\n");
      git(dir, "add", ".");
      git(dir, "commit", "-qm", "a");

      const { code, out } = run();

      expect(code).toBe(0);
      expect(await readFile(path.join(dir, "a.ts"), "utf8")).toBe(
        "formateado\n",
      );
      expect(out).toMatch(/a\.ts/);
      expect(out).toMatch(/commitea/i);
    },
    TIMEOUT_MS,
  );
});

describe("reglas después de traer la base", () => {
  it("piden formatear, el typecheck y los tests antes de seguir", async () => {
    const rules = (
      await readFile(path.join(PLUGIN_ROOT, "rules/fabrica.md"), "utf8")
    ).replace(/\s+/g, " ");
    const sync = rules.slice(rules.indexOf("git merge origin/<base>"));

    expect(sync).toMatch(/^.{0,120}fabrica-format/);
    expect(sync).toMatch(/fabrica-cmd typecheck/);
    expect(sync).toMatch(/fabrica-cmd test/);
  });
});
