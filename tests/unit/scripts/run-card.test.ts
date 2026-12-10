import { spawn } from "node:child_process";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

/**
 * Fase 7: cada corrida de un worker deja una ficha en .factory/runs/ y un
 * comentario en la issue, con lo que costó y cuántas vueltas dio. Sin eso no
 * se sabe si un cambio del plugin mejora o empeora la fábrica.
 */

const RUN_CARD = pluginFile("scripts/run-card.sh");
const TIMEOUT = 20_000;
const SESSION = "11111111-2222-3333-4444-555555555555";

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

let dir = "";

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

function run(
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [RUN_CARD, ...args], {
      cwd,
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

const agent = (type: string) =>
  JSON.stringify({
    type: "assistant",
    message: {
      content: [
        { type: "tool_use", name: "Agent", input: { subagent_type: type } },
      ],
    },
  });

async function project(
  opts: { result?: string; labels?: string; pr?: string } = {},
) {
  dir = await mkdtemp(path.join(tmpdir(), "run-card-"));
  const repo = path.join(dir, "repo");
  const home = path.join(dir, "home");
  const bin = path.join(dir, "bin");
  const wt = path.join(repo, ".claude/worktrees/impl-7");
  await mkdir(path.join(wt, ".factory/state"), { recursive: true });
  await writeFile(path.join(wt, ".factory/state/stop-gate-count"), "2\n");
  await writeFile(
    path.join(repo, ".claude/worktrees/impl-7.json"),
    opts.result ??
      JSON.stringify({
        type: "result",
        subtype: "success",
        is_error: false,
        num_turns: 143,
        total_cost_usd: 12.4,
        duration_ms: 4_680_000,
        session_id: SESSION,
        result: "PR abierto",
      }),
  );
  const sessions = path.join(
    home,
    ".claude/projects/-tmp-repo--claude-worktrees-impl-7",
  );
  await mkdir(sessions, { recursive: true });
  await writeFile(
    path.join(sessions, `${SESSION}.jsonl`),
    [
      agent("fabrica:code-reviewer"),
      agent("fabrica:ui-reviewer"),
      agent("fabrica:code-reviewer"),
      agent("Explore"),
    ].join("\n") + "\n",
  );
  await mkdir(bin, { recursive: true });
  const calls = path.join(dir, "gh-calls.log");
  await writeFile(
    path.join(bin, "gh"),
    `#!/usr/bin/env bash
echo "$@" >> "${calls}"
case "$1 $2" in
  "pr list") echo "${opts.pr ?? "206"}" ;;
  "issue view") for l in ${opts.labels ?? "in-progress"}; do echo "$l"; done ;;
  "issue comment") cat >> "${calls}" ;;
esac
`,
  );
  await chmod(path.join(bin, "gh"), 0o755);
  const env = {
    ...process.env,
    HOME: home,
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    WORKER_MODEL: "opus",
  };
  return { repo, env, calls };
}

async function card(repo: string) {
  const files = await readdir(path.join(repo, ".factory/runs"));
  expect(files).toHaveLength(1);
  return JSON.parse(
    await readFile(path.join(repo, ".factory/runs", files[0]!), "utf8"),
  );
}

describe("run-card.sh", () => {
  it(
    "deja la ficha con costo, turnos, gate, rondas de cada revisor y el PR",
    async () => {
      const { repo, env } = await project();

      const { code, stderr } = await run(
        ["7", "0", "1765300000", "1765304680"],
        repo,
        env,
      );

      expect(code, stderr).toBe(0);
      expect(await card(repo)).toMatchObject({
        issue: 7,
        exit: 0,
        minutes: 78,
        costUsd: 12.4,
        turns: 143,
        sessionId: SESSION,
        model: "opus",
        gateBlocks: 2,
        reviews: { code: 2, ui: 1 },
        outcome: "pr",
        pr: 206,
      });
    },
    TIMEOUT,
  );

  it(
    "comenta la corrida en la issue",
    async () => {
      const { repo, env, calls } = await project();

      await run(["7", "0", "1765300000", "1765304680"], repo, env);

      const log = await readFile(calls, "utf8");
      expect(log).toMatch(/issue comment 7/);
      expect(log).toMatch(/78 min/);
      expect(log).toMatch(/12\.40 USD/);
      expect(log).toMatch(/143 turnos/);
      expect(log).toMatch(/PR #206/);
    },
    TIMEOUT,
  );

  it(
    "marca needs-human cuando la issue quedó para una persona",
    async () => {
      const { repo, env } = await project({
        labels: "needs-human",
        pr: "",
      });

      await run(["7", "1", "1765300000", "1765300600"], repo, env);

      expect(await card(repo)).toMatchObject({
        outcome: "needs-human",
        pr: null,
        exit: 1,
      });
    },
    TIMEOUT,
  );

  // En la nube no hay worktree ni registro de sesión: claude-code-action deja
  // un execution_file con todos los mensajes y el resultado al final.
  it(
    "en la nube lee el execution_file de la Action y el gate de la raíz",
    async () => {
      const { repo, env } = await project();
      const exec = path.join(dir, "execution.json");
      await writeFile(
        exec,
        JSON.stringify([
          { type: "system", subtype: "init", session_id: SESSION },
          JSON.parse(agent("fabrica:code-reviewer")),
          JSON.parse(agent("fabrica:ui-reviewer")),
          JSON.parse(agent("fabrica:ui-reviewer")),
          {
            type: "result",
            num_turns: 50,
            total_cost_usd: 3.256,
            session_id: SESSION,
          },
        ]),
      );
      await mkdir(path.join(repo, ".factory/state"), { recursive: true });
      await writeFile(path.join(repo, ".factory/state/stop-gate-count"), "1\n");

      const { code, stderr } = await run(
        ["7", "0", "1765300000", "1765301200"],
        repo,
        { ...env, RUN_CARD_RESULT: exec, RUN_CARD_WORKTREE: "." },
      );

      expect(code, stderr).toBe(0);
      expect(await card(repo)).toMatchObject({
        minutes: 20,
        costUsd: 3.256,
        turns: 50,
        gateBlocks: 1,
        reviews: { code: 1, ui: 2 },
      });
    },
    TIMEOUT,
  );

  // truckconnect-admin #12 (2026-12-10): el gate nunca bloqueó, no hubo
  // contador, y la ficha imprimía "No such file or directory".
  it(
    "sin contador del gate cuenta 0 sin imprimir errores",
    async () => {
      const { repo, env } = await project();
      await rm(
        path.join(
          repo,
          ".claude/worktrees/impl-7/.factory/state/stop-gate-count",
        ),
      );

      const { code, stderr } = await run(
        ["7", "0", "1765300000", "1765304680"],
        repo,
        env,
      );

      expect(code).toBe(0);
      expect(stderr).toBe("");
      expect(await card(repo)).toMatchObject({ gateBlocks: 0 });
    },
    TIMEOUT,
  );

  // Un corte por límite de uso o un worker que murió no deja JSON.
  it(
    "sin el resultado del worker, deja la ficha con lo que sabe y no falla",
    async () => {
      const { repo, env } = await project({
        result: "You've hit your 5-hour limit\n",
        pr: "",
      });

      const { code } = await run(
        ["7", "1", "1765300000", "1765300060"],
        repo,
        env,
      );

      expect(code).toBe(0);
      expect(await card(repo)).toMatchObject({
        costUsd: null,
        turns: null,
        reviews: { code: 0, ui: 0 },
        outcome: "sin-pr",
        minutes: 1,
      });
    },
    TIMEOUT,
  );
});
