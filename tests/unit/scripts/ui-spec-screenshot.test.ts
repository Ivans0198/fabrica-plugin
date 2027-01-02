import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

// Bitácora TruckConnect, punto 11: el helper `screenshot()` y
// HIDE_UNSTABLE_CHROME estaban copiados en 25 specs del admin, cada copia con
// sus propias reglas. Capturas del viewport con un diálogo encima, scroll
// interno que quedaba donde lo dejó `scrollIntoView` y un indicador de pasos
// más ancho que el teléfono corrían las capturas en cada vuelta.
describe("helper compartido de capturas en la plantilla", () => {
  const helper = pluginFile("tests/support/screenshot.ts");
  const read = () => readFileSync(helper, "utf8");

  it("la plantilla trae tests/support/screenshot.ts", () => {
    expect(existsSync(helper)).toBe(true);
  });

  it("exporta lo que antes se copiaba en cada spec", () => {
    const source = read();
    for (const name of [
      "HIDE_UNSTABLE_CHROME",
      "SCREENSHOT_OPTIONS",
      "createMissingLocalBaseline",
      "captureElement",
      "expectNoSidewaysScroll",
    ]) {
      expect(source).toMatch(
        new RegExp(`export (const|async function|function) ${name}\\b`),
      );
    }
  });

  it("captura el elemento y vuelve a 0 su scroll interno", () => {
    const source = read();
    expect(source).toMatch(/scrollIntoView/);
    expect(source).toMatch(/scrollTop = 0/);
    expect(source).toMatch(/expect\(target\)\.toHaveScreenshot/);
  });

  it("compara el ancho de la página con el de la pantalla", () => {
    expect(read()).toMatch(/scrollWidth/);
    expect(read()).toMatch(/innerWidth/);
  });

  it("ui.spec.ts usa el helper y no lo copia", () => {
    const spec = readFileSync(pluginFile("tests/ui.spec.ts"), "utf8");
    expect(spec).toMatch(/from "\.\/support\/screenshot"/);
    expect(spec).not.toMatch(/const SCREENSHOT_OPTIONS =/);
    expect(spec).not.toMatch(/async function createMissingLocalBaseline/);
    expect(spec).toMatch(/expectNoSidewaysScroll\(page\)/);
  });

  it("las reglas piden importar el helper en cada spec", () => {
    const rules = readFileSync(pluginFile("rules/fabrica.md"), "utf8").replace(
      /\s+/g,
      " ",
    );
    expect(rules).toContain("tests/support/screenshot.ts");
    expect(rules).toMatch(/captureElement/);
    expect(rules).toMatch(/never copy/i);
  });
});
