import { spawnSync } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PLUGIN_ROOT } from "../../support/plugin-paths";

// Bitácora TruckConnect, punto 12: los PRs de una misma épica que tocan los
// mismos archivos se mergearon en serie a mano (ready, update-branch,
// esperar la CI, mergear, y otra vez con el siguiente). fabrica-merge-queue
// hace esa secuencia y se detiene en el primero que no queda verde.
const BIN = path.join(PLUGIN_ROOT, "bin/fabrica-merge-queue");
const TIMEOUT_MS = 30_000;

// Un gh falso que anota cada llamada. `pr checks N` sale con el código que
// diga FAIL_CHECKS_<N> (0 si falta); `pr view N` dice el estado de
// STATE_<N> (OPEN si falta).
const FAKE_GH = `#!/usr/bin/env bash
echo "gh $*" >> "$GH_LOG"
case "$1 $2" in
  "pr view")
    var="STATE_$3"; echo "\${!var:-OPEN}" ;;
  "pr checks")
    var="FAIL_CHECKS_$3"
    if [ "\${!var:-0}" != 0 ]; then echo "visual / compare	fail"; exit 1; fi
    echo "checks	pass" ;;
esac
exit 0
`;

describe("fabrica-merge-queue", () => {
  let dir = "";

  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = "";
  });

  async function setup(factory: object = {}): Promise<string> {
    dir = await mkdtemp(path.join(tmpdir(), "fabrica-merge-queue-"));
    const bin = path.join(dir, "bin");
    await mkdir(bin);
    await writeFile(path.join(bin, "gh"), FAKE_GH);
    await chmod(path.join(bin, "gh"), 0o755);
    spawnSync("git", ["init", "-q"], { cwd: dir });
    await writeFile(
      path.join(dir, "factory.json"),
      JSON.stringify({ stack: "node-ts", commands: {}, ...factory }),
    );
    return bin;
  }

  function run(
    bin: string,
    args: string[],
    env: Record<string, string> = {},
  ): { code: number | null; out: string } {
    const r = spawnSync("bash", [BIN, ...args], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        GH_LOG: path.join(dir, "gh.log"),
        FABRICA_MERGE_QUEUE_SETTLE: "0",
        ...env,
      },
    });
    return { code: r.status, out: r.stdout + r.stderr };
  }

  async function log(): Promise<string[]> {
    try {
      return (await readFile(path.join(dir, "gh.log"), "utf8"))
        .trim()
        .split("\n");
    } catch {
      return [];
    }
  }

  it(
    "pasa cada PR a listo, lo pone al día, espera la CI y lo mergea, en orden",
    async () => {
      const bin = await setup();

      const { code } = run(bin, ["12", "13"]);

      expect(code).toBe(0);
      const calls = (await log()).filter((c) => !c.startsWith("gh pr view"));
      expect(calls).toEqual([
        "gh pr ready 12",
        "gh pr update-branch 12",
        "gh pr checks 12 --watch --fail-fast --interval 30",
        "gh pr merge 12 --merge --delete-branch",
        "gh pr ready 13",
        "gh pr update-branch 13",
        "gh pr checks 13 --watch --fail-fast --interval 30",
        "gh pr merge 13 --merge --delete-branch",
      ]);
    },
    TIMEOUT_MS,
  );

  it(
    "se detiene en el primer PR que no queda verde y no toca los siguientes",
    async () => {
      const bin = await setup();

      const { code, out } = run(bin, ["12", "13"], { FAIL_CHECKS_12: "1" });

      expect(code).not.toBe(0);
      const calls = await log();
      expect(calls.some((c) => c.startsWith("gh pr merge"))).toBe(false);
      expect(calls.some((c) => c.includes(" 13"))).toBe(false);
      expect(out).toMatch(/#12/);
      expect(out).toMatch(/13/);
    },
    TIMEOUT_MS,
  );

  it(
    "usa factory.json → mergeMethod, y --method gana sobre él",
    async () => {
      const bin = await setup({ mergeMethod: "squash" });

      run(bin, ["12"]);
      run(bin, ["--method", "rebase", "14"]);

      const merges = (await log()).filter((c) => c.startsWith("gh pr merge"));
      expect(merges).toEqual([
        "gh pr merge 12 --squash --delete-branch",
        "gh pr merge 14 --rebase --delete-branch",
      ]);
    },
    TIMEOUT_MS,
  );

  it(
    "salta un PR ya mergeado",
    async () => {
      const bin = await setup();

      const { code } = run(bin, ["12", "13"], { STATE_12: "MERGED" });

      expect(code).toBe(0);
      const calls = await log();
      expect(calls.filter((c) => / 12( |$)/.test(c))).toEqual([
        "gh pr view 12 --json state -q .state",
      ]);
      expect(calls).toContain("gh pr merge 13 --merge --delete-branch");
    },
    TIMEOUT_MS,
  );

  it(
    "rechaza un método que no existe y un PR que no es número",
    async () => {
      const bin = await setup();

      expect(run(bin, ["--method", "fast", "12"]).code).not.toBe(0);
      expect(run(bin, ["doce"]).code).not.toBe(0);
      expect(run(bin, []).code).not.toBe(0);
      expect(await log()).toEqual([]);
    },
    TIMEOUT_MS,
  );
});
