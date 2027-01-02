import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

// admin #128 y #130 (2026-12-30): capturas y tests unitarios que cambiaban
// cada día o al cruzar un minuto del reloj real.
describe("reloj fijo en las pruebas de la plantilla", () => {
  const clock = pluginFile("tests/support/clock.ts");

  it("la plantilla trae un instante fijo en tests/support/clock.ts", () => {
    expect(existsSync(clock)).toBe(true);
    expect(readFileSync(clock, "utf8")).toMatch(
      /export const E2E_NOW = new Date\("\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z"\)/,
    );
  });

  it("ui.spec.ts fija el reloj del navegador antes de cada goto", () => {
    const spec = readFileSync(pluginFile("tests/ui.spec.ts"), "utf8");
    const gotos = spec.match(/await page\.goto\(/g) ?? [];
    const fixed =
      spec.match(
        /await page\.clock\.setFixedTime\(E2E_NOW\);\s*await page\.goto\(/g,
      ) ?? [];

    expect(spec).toContain('import { E2E_NOW } from "./support/clock";');
    expect(gotos.length).toBeGreaterThan(0);
    expect(fixed.length).toBe(gotos.length);
    expect(spec.match(/setFixedTime\(/g)?.length).toBe(gotos.length);
  });

  it("las reglas piden el mismo instante en tests unitarios y mocks", () => {
    const rules = readFileSync(pluginFile("rules/fabrica.md"), "utf8").replace(
      /\s+/g,
      " ",
    );

    expect(rules).toContain("tests/support/clock.ts");
    expect(rules).toContain("vi.setSystemTime(E2E_NOW)");
    expect(rules).toMatch(/mock backend/);
  });
});
