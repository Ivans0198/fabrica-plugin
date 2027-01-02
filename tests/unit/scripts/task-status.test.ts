import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

const SCRIPT = pluginFile("scripts/task-status.sh");

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [SCRIPT, ...args], {
      cwd,
      env,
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

/** `gh` de mentira: anota cada llamada y responde lo mínimo del board. */
const FAKE_GH = `#!/usr/bin/env bash
echo "$*" >> "$GH_LOG"
case "$1 $2" in
  "repo view") echo "o/r" ;;
  "project item-list") echo '{"items":[{"id":"ITEM","content":{"url":"https://github.com/o/r/issues/7"}}]}' ;;
esac
exit 0
`;

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })),
  );
});

async function setup(withBoard: boolean) {
  const dir = await mkdtemp(path.join(tmpdir(), "task-status-"));
  dirs.push(dir);
  const bin = path.join(dir, "bin");
  await mkdir(bin);
  await writeFile(path.join(bin, "gh"), FAKE_GH);
  await chmod(path.join(bin, "gh"), 0o755);
  if (withBoard) {
    await mkdir(path.join(dir, ".plan"));
    await writeFile(
      path.join(dir, ".plan", "project.json"),
      JSON.stringify({
        owner: "o",
        projectNumber: 1,
        projectId: "P",
        statusFieldId: "F",
        statusOptions: { Todo: "T", "In Progress": "I" },
      }),
    );
  }
  const log = path.join(dir, "gh.log");
  await writeFile(log, "");
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    GH_LOG: log,
  };
  return {
    dir,
    env,
    calls: async () =>
      (await readFile(log, "utf8")).trim().split("\n").filter(Boolean),
  };
}

describe("task-status.sh", () => {
  it("sin board, Todo deja la issue en la cola con `pending`", async () => {
    const { dir, env, calls } = await setup(false);
    const r = await run(["7", "Todo"], dir, env);
    expect(r.code).toBe(0);
    expect(await calls()).toContain("issue edit 7 --add-label pending");
  });

  it("sin board, otro estado no toca las etiquetas", async () => {
    const { dir, env, calls } = await setup(false);
    const r = await run(["7", "In Progress"], dir, env);
    expect(r.code).toBe(0);
    expect((await calls()).some((c) => c.startsWith("issue edit"))).toBe(false);
  });

  it("con FABRICA_NO_QUEUE=1 no encola: create-issues lo hace al final", async () => {
    const { dir, env, calls } = await setup(false);
    const r = await run(["7", "Todo"], dir, { ...env, FABRICA_NO_QUEUE: "1" });
    expect(r.code).toBe(0);
    expect((await calls()).some((c) => c.startsWith("issue edit"))).toBe(false);
  });

  it("con board, Todo mueve la tarjeta y también pone `pending`", async () => {
    const { dir, env, calls } = await setup(true);
    const r = await run(["7", "Todo"], dir, env);
    expect(r.code).toBe(0);
    const c = await calls();
    expect(c.some((x) => x.startsWith("project item-edit --id ITEM"))).toBe(
      true,
    );
    expect(c).toContain("issue edit 7 --add-label pending");
  });
});
