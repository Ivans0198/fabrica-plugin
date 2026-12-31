import { spawn, execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

const SCRIPT = pluginFile("scripts/keep-reviewed-baselines.sh");

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(args: readonly string[], cwd: string): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [SCRIPT, ...args], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c: Buffer) => (stdout += c.toString()));
    child.stderr.on("data", (c: Buffer) => (stderr += c.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })),
  );
});

const SNAP = "tests/e2e/orders.spec.ts-snapshots";

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

/**
 * Un repo con dos capturas en la rama, ya regeneradas y en el índice como
 * las deja update-visual-baselines.sh, más una nueva. El artefacto
 * visual-diff revisado solo trae una de las cambiadas y la nueva.
 */
async function setup() {
  const dir = await mkdtemp(path.join(tmpdir(), "keep-reviewed-"));
  dirs.push(dir);
  const repo = path.join(dir, "repo");
  await mkdir(path.join(repo, SNAP), { recursive: true });
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "t@t");
  git(repo, "config", "user.name", "t");
  for (const f of ["list-phone", "list-phone-wide"]) {
    await writeFile(path.join(repo, SNAP, `${f}-chromium-linux.png`), "old");
  }
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "base");
  for (const f of ["list-phone", "list-phone-wide", "detail-desktop"]) {
    await writeFile(path.join(repo, SNAP, `${f}-chromium-linux.png`), "new");
  }
  git(repo, "add", ".");

  const diff = path.join(dir, "visual-diff");
  const a = path.join(diff, "e2e-orders-list-abc12-chromium");
  const b = path.join(diff, "e2e-orders-detail-def34-chromium-retry1");
  await mkdir(a, { recursive: true });
  await mkdir(b, { recursive: true });
  await writeFile(path.join(a, "list-phone-actual.png"), "x");
  await writeFile(path.join(a, "list-phone-expected.png"), "x");
  await writeFile(path.join(a, "list-phone-diff.png"), "x");
  await writeFile(path.join(b, "detail-desktop-actual.png"), "x");
  return { repo, diff };
}

describe("keep-reviewed-baselines.sh", () => {
  it("deja en el índice solo las capturas del visual-diff revisado", async () => {
    const { repo, diff } = await setup();

    const r = await run([diff], repo);

    expect(r.code).toBe(0);
    const staged = git(repo, "diff", "--cached", "--name-only")
      .trim()
      .split("\n")
      .sort();
    expect(staged).toEqual([
      `${SNAP}/detail-desktop-chromium-linux.png`,
      `${SNAP}/list-phone-chromium-linux.png`,
    ]);
  });

  it("devuelve la que nadie revisó a como está en la rama y la nombra", async () => {
    const { repo, diff } = await setup();

    const r = await run([diff], repo);

    const wide = path.join(repo, SNAP, "list-phone-wide-chromium-linux.png");
    expect(readFileSync(wide, "utf8")).toBe("old");
    expect(r.stderr).toMatch(/list-phone-wide-chromium-linux\.png/);
    expect(git(repo, "diff", "--name-only")).toBe("");
  });

  it("borra una captura nueva que no estaba en el visual-diff", async () => {
    const { repo, diff } = await setup();
    await rm(path.join(diff, "e2e-orders-detail-def34-chromium-retry1"), {
      recursive: true,
    });

    const r = await run([diff], repo);

    expect(r.code).toBe(0);
    expect(
      existsSync(path.join(repo, SNAP, "detail-desktop-chromium-linux.png")),
    ).toBe(false);
    expect(r.stderr).toMatch(/detail-desktop-chromium-linux\.png/);
  });

  it("falla si el visual-diff no trae ninguna captura", async () => {
    const { repo } = await setup();
    const empty = await mkdtemp(path.join(tmpdir(), "empty-diff-"));
    dirs.push(empty);

    const r = await run([empty], repo);

    expect(r.code).not.toBe(0);
    expect(r.stderr).toMatch(/visual-diff/);
  });
});
