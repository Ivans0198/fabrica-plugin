import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../../support/plugin-paths";

/**
 * Un runner propio en vez de los de GitHub. El 2026-12-19 GitHub dejó de
 * correr los jobs de los repos privados por la facturación ("recent account
 * payments have failed or your spending limit needs to be increased") y todo
 * el CI de TruckConnect quedó parado. Un runner en la máquina de la persona es
 * gratis y sin límite de minutos. Cada proyecto lo elige con la variable
 * `FABRICA_RUNS_ON` (JSON: `["self-hosted","fabrica"]`); sin ella, todo sigue
 * en `ubuntu-latest`.
 */

const WORKFLOWS_DIR = path.join(REPO_ROOT, ".github/workflows");
const RUNS_ON = "${{ fromJSON(vars.FABRICA_RUNS_ON || '\"ubuntu-latest\"') }}";
const HOSTED = "runner.environment == 'github-hosted'";

interface Step {
  name?: string;
  if?: string;
  run?: string;
}

interface Job {
  "runs-on"?: unknown;
  uses?: string;
  steps?: Step[];
}

const workflows = readdirSync(WORKFLOWS_DIR)
  .filter((file) => file.endsWith(".yml"))
  .map((file) => ({
    file,
    jobs: (
      load(readFileSync(path.join(WORKFLOWS_DIR, file), "utf8")) as {
        jobs: Record<string, Job>;
      }
    ).jobs,
  }));

const jobs = workflows.flatMap(({ file, jobs }) =>
  Object.entries(jobs).map(([id, job]) => ({ where: `${file}:${id}`, job })),
);

const steps = jobs.flatMap(({ where, job }) =>
  (job.steps ?? []).map((step) => ({ where, step })),
);

describe("runner elegido por el proyecto", () => {
  it("todo job que corre en un runner lo toma de FABRICA_RUNS_ON", () => {
    const fixed = jobs
      .filter(({ job }) => job.uses === undefined)
      .filter(({ job }) => job["runs-on"] !== RUNS_ON)
      .map(({ where }) => where);
    expect(fixed).toEqual([]);
  });

  it("los pasos con sudo solo corren en los runners de GitHub", () => {
    const unguarded = steps
      .filter(({ step }) => /\bsudo\b/.test(step.run ?? ""))
      .filter(({ step }) => !(step.if ?? "").includes(HOSTED))
      .map(({ where, step }) => `${where} ${step.name ?? step.run}`);
    expect(unguarded).toEqual([]);
  });

  it("playwright instala dependencias del sistema solo en los runners de GitHub", () => {
    const unguarded = steps
      .filter(({ step }) => /--with-deps/.test(step.run ?? ""))
      .filter(({ step }) => !(step.run ?? "").includes(HOSTED))
      .map(({ where }) => where);
    expect(unguarded).toEqual([]);
  });
});
