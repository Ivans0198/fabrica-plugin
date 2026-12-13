import { spawn } from "node:child_process";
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
import { PLUGIN_ROOT, pluginFile } from "../../support/plugin-paths";

/**
 * Fase 7: "mergeado sin cambios humanos". Las fichas de .factory/runs dicen
 * qué PR dejó cada worker y cuándo terminó; un commit de una persona en ese PR
 * después de esa hora es trabajo que la fábrica no hizo sola. Los commits de
 * bots (la línea base visual aceptada) no cuentan.
 */

const RUN_REPORT = pluginFile("scripts/run-report.sh");
const TIMEOUT = 20_000;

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

interface Card {
  issue: number;
  finishedAt: string;
  minutes: number;
  costUsd: number;
  outcome: string;
  pr: number | null;
}

interface Commit {
  at: string;
  login: string;
  title: string;
}

const card = (c: Partial<Card> & { issue: number }): Card => ({
  finishedAt: "2026-12-11T10:00:00Z",
  minutes: 10,
  costUsd: 0.5,
  outcome: "pr",
  pr: null,
  ...c,
});

async function project(
  cards: Card[],
  prs: Record<number, { state: string; commits: Commit[] }> = {},
) {
  dir = await mkdtemp(path.join(tmpdir(), "run-report-"));
  const repo = path.join(dir, "repo");
  const runs = path.join(repo, ".factory/runs");
  const bin = path.join(dir, "bin");
  await mkdir(runs, { recursive: true });
  await mkdir(bin, { recursive: true });
  for (const [i, c] of cards.entries()) {
    await writeFile(
      path.join(runs, `${c.issue}-${1000 + i}.json`),
      JSON.stringify(c),
    );
  }
  for (const [n, pr] of Object.entries(prs)) {
    await writeFile(
      path.join(dir, `pr-${n}.json`),
      JSON.stringify({
        state: pr.state,
        commits: pr.commits.map((c) => ({
          committedDate: c.at,
          messageHeadline: c.title,
          authors: [{ login: c.login, name: c.login }],
        })),
      }),
    );
  }
  await writeFile(
    path.join(bin, "gh"),
    `#!/usr/bin/env bash
[ "$1 $2" = "pr view" ] && cat "${dir}/pr-$3.json"
`,
  );
  await chmod(path.join(bin, "gh"), 0o755);
  const env = {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
  };
  return { repo, env };
}

function run(cwd: string, env: NodeJS.ProcessEnv): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [RUN_REPORT], {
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

const WORKER = "Ivans0198";
const BOT = "github-actions[bot]";

describe("run-report.sh", () => {
  it(
    "un PR mergeado con solo commits del worker y de bots cuenta sin cambios humanos",
    async () => {
      const { repo, env } = await project([card({ issue: 28, pr: 29 })], {
        29: {
          state: "MERGED",
          commits: [
            { at: "2026-12-11T09:50:00Z", login: WORKER, title: "fix: x" },
            { at: "2026-12-11T11:00:00Z", login: BOT, title: "test(visual)" },
          ],
        },
      });

      const r = await run(repo, env);

      expect(r.code).toBe(0);
      expect(r.stdout).toMatch(/#28 .*PR #29.*mergeado.*sin cambios humanos/);
      expect(r.stdout).toMatch(/1 de 1 PRs mergeados sin cambios humanos/);
    },
    TIMEOUT,
  );

  it(
    "un commit de una persona después del worker cuenta y se nombra",
    async () => {
      const { repo, env } = await project([card({ issue: 4, pr: 26 })], {
        26: {
          state: "MERGED",
          commits: [
            { at: "2026-12-11T09:50:00Z", login: WORKER, title: "fix: x" },
            {
              at: "2026-12-12T18:11:00Z",
              login: WORKER,
              title: "merge origin/main into impl-4",
            },
          ],
        },
      });

      const r = await run(repo, env);

      expect(r.stdout).toMatch(/#4 .*PR #26.*1 commit humano/);
      expect(r.stdout).toContain("merge origin/main into impl-4");
      expect(r.stdout).toMatch(/0 de 1 PRs mergeados sin cambios humanos/);
    },
    TIMEOUT,
  );

  it(
    "suma las corridas de una misma issue y mide desde la última",
    async () => {
      const { repo, env } = await project(
        [
          card({
            issue: 3,
            finishedAt: "2026-12-11T10:00:00Z",
            minutes: 20,
            costUsd: 1.25,
            outcome: "needs-human",
            pr: 17,
          }),
          card({
            issue: 3,
            finishedAt: "2026-12-11T12:00:00Z",
            minutes: 13,
            costUsd: 1,
            pr: 17,
          }),
        ],
        {
          17: {
            state: "MERGED",
            commits: [
              { at: "2026-12-11T11:00:00Z", login: WORKER, title: "fix: y" },
            ],
          },
        },
      );

      const r = await run(repo, env);

      expect(r.stdout).toMatch(/#3 .*2 corridas.*33 min.*2\.25 USD/);
      expect(r.stdout).toMatch(/sin cambios humanos/);
      // Sin commits de una persona, pero alguien tuvo que decidir.
      expect(r.stdout).toMatch(/#3 .*pasó por needs-human/);
      expect(r.stdout).toMatch(
        /PRs mergeados que pasaron por needs-human: 1\./,
      );
    },
    TIMEOUT,
  );

  it(
    "las corridas sin PR y los PRs abiertos no entran en la cuenta de mergeados",
    async () => {
      const { repo, env } = await project(
        [
          card({ issue: 9, outcome: "sin-pr", costUsd: 0.25 }),
          card({ issue: 10, pr: 31, costUsd: 0.25 }),
        ],
        { 31: { state: "OPEN", commits: [] } },
      );

      const r = await run(repo, env);

      expect(r.stdout).toMatch(/#9 .*sin PR/);
      expect(r.stdout).toMatch(/#10 .*PR #31.*abierto/);
      expect(r.stdout).toMatch(/0 de 0 PRs mergeados/);
      expect(r.stdout).toMatch(/Costo total: 0\.50 USD/);
    },
    TIMEOUT,
  );

  it(
    "sin fichas lo dice y sale bien",
    async () => {
      dir = await mkdtemp(path.join(tmpdir(), "run-report-"));

      const r = await run(dir, process.env);

      expect(r.code).toBe(0);
      expect(r.stdout).toMatch(/No hay fichas/);
    },
    TIMEOUT,
  );

  it("la guía dice cómo ver el resumen", async () => {
    const guide = await readFile(
      path.join(PLUGIN_ROOT, "docs/GUIA-DE-LA-FABRICA.md"),
      "utf8",
    );
    expect(guide).toMatch(/fabrica-runs/);
    expect(guide).toMatch(/sin cambios humanos/);
  });
});
