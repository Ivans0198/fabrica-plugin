import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../../support/plugin-paths";

/**
 * Fase 7: la corrida en la nube deja la misma ficha que la local
 * (scripts/run-card.sh) y su comentario 📊 en la issue.
 */

interface Step {
  name?: string;
  id?: string;
  if?: string;
  env?: Record<string, string>;
  run?: string;
}

const steps = (
  load(
    readFileSync(
      path.join(REPO_ROOT, ".github/workflows/claude-backlog.yml"),
      "utf8",
    ),
  ) as { jobs: { implement: { steps: Step[] } } }
).jobs.implement.steps;

const index = (pred: (s: Step) => boolean) => steps.findIndex(pred);

describe("claude-backlog.yml: ficha de la corrida", () => {
  const claude = index((s) => s.id === "claude");
  const start = index((s) => (s.run ?? "").includes("RUN_START="));
  const card = index((s) => (s.run ?? "").includes("run-card.sh"));

  it("anota la hora de inicio antes de lanzar al agente", () => {
    expect(start).toBeGreaterThan(-1);
    expect(start).toBeLessThan(claude);
  });

  it("deja la ficha después del agente, también si falló", () => {
    expect(card).toBeGreaterThan(claude);
    const step = steps[card]!;
    expect(step.if).toMatch(/always\(\)/);
    expect(step.if).toMatch(/steps\.gate\.outputs\.skip != 'true'/);
    expect(step.if).toMatch(/github\.event_name == 'issues'/);
  });

  it("lee el execution_file de la Action y el gate de la raíz del checkout", () => {
    const step = steps[card]!;
    expect(step.env?.RUN_CARD_RESULT).toContain(
      "steps.claude.outputs.execution_file",
    );
    expect(step.env?.RUN_CARD_WORKTREE).toBe(".");
    expect(step.env?.WORKER_MODEL).toContain("FACTORY_MODEL");
  });

  it("no tumba el job si la ficha falla", () => {
    expect(steps[card]!.run).toMatch(/\|\| true/);
  });
});
