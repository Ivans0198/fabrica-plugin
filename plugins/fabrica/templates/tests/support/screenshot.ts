/**
 * Lo que toda captura necesita, en un solo lugar. Cada spec lo importa de
 * aquí; no lo copies. Copiado en cada archivo, cada copia terminaba con sus
 * propias reglas y las capturas fallaban por motivos distintos en cada spec.
 *
 * Lo propio del proyecto (un badge con contador, un mapa) se agrega a
 * HIDE_UNSTABLE_CHROME aquí mismo, para todas las specs a la vez.
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { shouldCreateMissingSnapshot } from "./missing-snapshot-policy";
import { snapshotCreatedNotice } from "./visual-baseline-notice";

// Lo que cambia solo entre una corrida y otra y no es de la app: el
// indicador de `next dev`, que cuenta los errores de la sesión ("1 Issue" en
// una corrida, nada en la siguiente), y las animaciones infinitas, que
// `animations: "disabled"` no siempre detiene.
export const HIDE_UNSTABLE_CHROME = `
  nextjs-portal { display: none !important; }
  .animate-ping, .animate-pulse { animation: none !important; }
`;

// Con qué condiciones se toma cada captura, sembrada o comparada. Se pasan a
// mano y a los dos lados a propósito: la captura sembrada la compara la
// propia corrida un instante después, y si un día Playwright cambiara un
// default, la semilla y la comparación dejarían de salir de las mismas
// condiciones.
export const SCREENSHOT_OPTIONS = {
  animations: "disabled",
  caret: "hide",
  scale: "css",
  style: HIDE_UNSTABLE_CHROME,
} as const;

// Presupuesto ABSOLUTO, no un ratio: un `maxDiffPixelRatio` crece con el alto
// de la página y en una página larga un botón entero cabe en el 1%. El 20 es
// un punto de partida; se mide con un PR sin cambios visuales.
export const MAX_DIFF_PIXELS = 20;

/**
 * Espera a lo que de verdad mueve píxeles: las fuentes y las imágenes. Una
 * imagen con loading="lazy" fuera del primer pantallazo saldría vacía o no
 * según el momento, así que se cargan todas antes.
 */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const images = Array.from(document.images);
    for (const image of images) image.loading = "eager";
    await Promise.all(
      images.map((image) => image.decode().catch(() => undefined)),
    );
    await document.fonts.ready;
  });
}

/**
 * Escribe la captura local que falte, ANTES de compararla.
 *
 * Fuera de Linux no hay línea base versionada. Playwright escribe la captura
 * que falta y aun así hunde el test, así que las capturas recién creadas se
 * leían como regresiones. Una captura que ya existe no se toca, ni aquí ni en
 * Linux.
 */
export async function createMissingLocalBaseline(
  name: string,
  capture: () => Promise<Buffer>,
): Promise<void> {
  const expectedPath = test.info().snapshotPath(name, { kind: "screenshot" });
  if (
    !shouldCreateMissingSnapshot(process.platform, existsSync(expectedPath))
  ) {
    return;
  }
  await mkdir(path.dirname(expectedPath), { recursive: true });
  await writeFile(expectedPath, await capture());
  console.log(snapshotCreatedNotice(name));
}

/** La página entera, para una pantalla sin nada encima. */
export async function capturePage(page: Page, name: string): Promise<void> {
  await settle(page);
  await createMissingLocalBaseline(name, () =>
    page.screenshot({ ...SCREENSHOT_OPTIONS, fullPage: true }),
  );
  await expect(page).toHaveScreenshot(name, {
    ...SCREENSHOT_OPTIONS,
    fullPage: true,
    maxDiffPixels: MAX_DIFF_PIXELS,
  });
}

/**
 * Solo el elemento: un diálogo, una tarjeta, una sección bajo el primer
 * pantallazo. Una captura del viewport con un diálogo encima arrastra lo que
 * haya detrás, que cambia por su cuenta.
 *
 * `scrollIntoView` mueve también el scroll interno del elemento y de lo que
 * tiene dentro, y lo deja distinto en cada corrida. Después de traerlo a la
 * vista, ese scroll vuelve a 0 para que la captura empiece siempre arriba.
 */
export async function captureElement(
  page: Page,
  target: Locator,
  name: string,
): Promise<void> {
  await settle(page);
  await target.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
    for (const node of [element, ...element.querySelectorAll("*")]) {
      if (node.scrollTop !== 0 || node.scrollLeft !== 0) {
        node.scrollTop = 0;
        node.scrollLeft = 0;
      }
    }
  });
  await createMissingLocalBaseline(name, () =>
    target.screenshot(SCREENSHOT_OPTIONS),
  );
  await expect(target).toHaveScreenshot(name, {
    ...SCREENSHOT_OPTIONS,
    maxDiffPixels: MAX_DIFF_PIXELS,
  });
}

/**
 * La página no es más ancha que la pantalla. Un elemento que se sale (un
 * indicador de pasos a 375 px) corre todas las capturas de ese viewport; este
 * test dice cuál es la causa en vez de dejar 14 capturas en rojo.
 */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    screen: window.innerWidth,
  }));
  expect(
    widths.page,
    `la página mide ${widths.page}px en una pantalla de ${widths.screen}px`,
  ).toBeLessThanOrEqual(widths.screen);
}
