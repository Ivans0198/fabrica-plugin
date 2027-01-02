import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

// Las capturas de la plantilla salen del helper compartido (punto 11).
const UI_SPEC_PATH = pluginFile("tests/support/screenshot.ts");

/**
 * El presupuesto de diferencia de una captura tiene que ser ABSOLUTO.
 *
 * Un presupuesto por ratio (`maxDiffPixelRatio`) crece con el alto de la
 * página: cuanto más larga, más píxeles caben debajo del mismo porcentaje. Un
 * cambio en un componente pequeño se reparte entre miles de píxeles y pasa
 * desapercibido, y el punto ciego crece solo según crece la app. Medido en el
 * proyecto de origen (issue #77): una regresión real de 1756 píxeles cabía
 * holgadamente bajo el ratio que había.
 *
 * `maxDiffPixels` no crece con la página, y por eso es el que vale.
 */
describe("presupuesto de diferencia visual", () => {
  it("ninguna captura fullPage lleva maxDiffPixelRatio", () => {
    const source = readFileSync(UI_SPEC_PATH, "utf8");
    // Sin los comentarios: el que explica esta misma regla tiene que poder
    // nombrar lo que prohíbe. Lo que se vigila es el código.
    const code = source
      .split("\n")
      .filter((line) => !line.trim().startsWith("//"))
      .join("\n");

    expect(code).toMatch(/fullPage: true/);
    expect(code).not.toMatch(/maxDiffPixelRatio/);
  });
});

/**
 * Una captura de página completa no hace scroll: las imágenes con
 * `loading="lazy"` lejos del primer pantallazo salen vacías o no, según el
 * momento. Así quedó la línea base del portafolio de refastidioso a 375 px:
 * cuatro tarjetas en blanco, y aceptarla fija un render que cambia solo.
 */
describe("capturas con imágenes diferidas", () => {
  it("carga todas las imágenes antes de la captura de página completa", () => {
    const source = readFileSync(UI_SPEC_PATH, "utf8");
    const beforeCapture = source.slice(
      0,
      source.indexOf("toHaveScreenshot(name"),
    );

    expect(beforeCapture).toMatch(/loading = "eager"/);
    expect(beforeCapture).toMatch(/\.decode\(\)/);
  });
});

/**
 * `next dev` dibuja su indicador de desarrollo en una esquina y cuenta los
 * errores de la sesión: "1 Issue" en una corrida, nada en la siguiente. En
 * truckconnect-admin (PR #1, 2026-12-10) las bases locales lo traían y el
 * job visual falló por 3732 píxeles.
 */
describe("capturas sin el indicador de desarrollo de Next", () => {
  it("las opciones comunes de captura ocultan nextjs-portal", () => {
    const source = readFileSync(UI_SPEC_PATH, "utf8");
    const hidden = source.slice(
      source.indexOf("export const HIDE_UNSTABLE_CHROME"),
      source.indexOf("`;", source.indexOf("export const HIDE_UNSTABLE_CHROME")),
    );
    const options = source.slice(
      source.indexOf("export const SCREENSHOT_OPTIONS"),
      source.indexOf(
        "} as const;",
        source.indexOf("export const SCREENSHOT_OPTIONS"),
      ),
    );

    expect(hidden).toMatch(/nextjs-portal\s*\{\s*display:\s*none/);
    expect(options).toMatch(/style: HIDE_UNSTABLE_CHROME/);
  });
});
