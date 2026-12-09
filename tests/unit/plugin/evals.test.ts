import {
  accessSync,
  constants,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { PLUGIN_ROOT } from "../../support/plugin-paths";

/**
 * Fase 7: los evals de `claude plugin eval` cuestan plata y minutos, así que
 * un caso mal escrito se tiene que ver aquí, gratis, y no a mitad de una
 * corrida.
 */

const EVALS = path.join(PLUGIN_ROOT, "evals");

interface Case {
  schema_version?: string;
  name?: string;
  plugins?: string[];
  context?: { scaffold_script?: string };
  execution?: { prompt?: string; allowed_tools?: string[] };
  graders?: { name?: string; type?: string }[];
}

const cases = readdirSync(EVALS).filter(
  (entry) =>
    statSync(path.join(EVALS, entry)).isDirectory() &&
    entry !== "results" &&
    readdirSync(path.join(EVALS, entry)).includes("case.yaml"),
);

describe("evals del plugin", () => {
  it("hay casos", () => {
    expect(cases.length).toBeGreaterThan(0);
  });

  it.each(cases)("%s está bien formado", (dir) => {
    const text = readFileSync(path.join(EVALS, dir, "case.yaml"), "utf8");
    const c = load(text) as Case;

    expect(c.schema_version).toBe("1.1");
    expect(c.name).toBe(dir);
    expect(c.plugins).toEqual(["../.."]);
    expect(c.execution?.prompt?.trim()).toBeTruthy();
    expect(c.graders?.length).toBeGreaterThan(0);
    for (const g of c.graders ?? []) {
      expect(g.name).toBeTruthy();
      expect([
        "regex",
        "tool_used",
        "tool_order",
        "file_exists",
        "llm",
        "baseline",
      ]).toContain(g.type);
    }
    const scaffold = c.context?.scaffold_script;
    if (scaffold) {
      expect(() =>
        accessSync(path.join(EVALS, dir, scaffold), constants.X_OK),
      ).not.toThrow();
    }
  });

  // El sandbox de los evals no corre Bash en todas las máquinas (Ubuntu con
  // userns restringido: "apply-seccomp ... Permission denied"). Un caso que
  // depende de la terminal mide la máquina, no la fábrica.
  it.each(cases)("%s no depende de Bash", (dir) => {
    const c = load(
      readFileSync(path.join(EVALS, dir, "case.yaml"), "utf8"),
    ) as Case;

    expect(c.execution?.allowed_tools ?? []).not.toContain("Bash");
  });
});
