import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

/**
 * fabrica-eas-check revisa el eas.json de una app de Expo antes de que
 * /fabrica:publish lance un build. Salió de preparar el primer build de
 * truckconnect-mobile (2026-12-03): un perfil sin APK no se instala fuera de
 * Play, sin autoIncrement Android no deja actualizar, y un build de
 * producción con los datos de prueba adentro les miente a los conductores.
 */

const EAS_CHECK = pluginFile("scripts/eas-check.sh");
const TIMEOUT = 20_000;

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(args: string[], cwd: string): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [EAS_CHECK, ...args], {
      cwd,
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

const GOOD = {
  cli: { version: ">= 16.0.0", appVersionSource: "remote" },
  build: {
    development: {
      developmentClient: true,
      distribution: "internal",
      android: { buildType: "apk" },
    },
    demo: {
      distribution: "internal",
      autoIncrement: true,
      android: { buildType: "apk" },
      env: { APP_VARIANT: "demo", EXPO_PUBLIC_DEMO: "1" },
    },
    production: {
      distribution: "internal",
      autoIncrement: true,
      android: { buildType: "apk" },
      env: { EXPO_PUBLIC_API_URL: "https://api.example.com" },
    },
  },
};

type EasJson = typeof GOOD & Record<string, unknown>;

function clone(): EasJson {
  return JSON.parse(JSON.stringify(GOOD)) as EasJson;
}

describe("fabrica-eas-check", () => {
  let dir = "";

  afterEach(async () => {
    if (dir) {
      await rm(dir, { recursive: true, force: true });
      dir = "";
    }
  });

  async function project(eas: unknown | null): Promise<string> {
    dir = await mkdtemp(path.join(tmpdir(), "fabrica-eas-"));
    const repo = path.join(dir, "repo");
    await mkdir(repo);
    if (eas !== null)
      await writeFile(path.join(repo, "eas.json"), JSON.stringify(eas));
    return repo;
  }

  it(
    "un eas.json bien armado pasa, para cada perfil y para todos",
    async () => {
      const repo = await project(GOOD);

      for (const args of [["demo"], ["production"], []]) {
        const { code, stderr } = await run(args, repo);
        expect(code, `${args.join(" ")}: ${stderr}`).toBe(0);
      }
    },
    TIMEOUT,
  );

  it(
    "sin eas.json, falla y dice que falta",
    async () => {
      const repo = await project(null);

      const { code, stderr } = await run(["demo"], repo);

      expect(code).toBe(1);
      expect(stderr).toMatch(/eas\.json/);
    },
    TIMEOUT,
  );

  it(
    "un perfil que no existe es un error",
    async () => {
      const repo = await project(GOOD);

      const { code, stderr } = await run(["staging"], repo);

      expect(code).toBe(1);
      expect(stderr).toMatch(/staging/);
    },
    TIMEOUT,
  );

  it(
    "producción con los datos de prueba, o sin una API en https, falla",
    async () => {
      for (const env of [
        {
          EXPO_PUBLIC_API_URL: "https://api.example.com",
          EXPO_PUBLIC_DEMO: "1",
        },
        { EXPO_PUBLIC_API_URL: "http://api.example.com" },
        { EXPO_PUBLIC_API_URL: "https://localhost:3000" },
        { EXPO_PUBLIC_API_URL: "http://10.0.2.2:3000" },
        {},
      ]) {
        const eas = clone();
        eas.build.production.env = env as typeof GOOD.build.production.env;
        const repo = await project(eas);

        const { code, stderr } = await run(["production"], repo);

        expect(code, JSON.stringify(env)).toBe(1);
        expect(stderr).toMatch(/production/);
        await rm(dir, { recursive: true, force: true });
      }
    },
    TIMEOUT,
  );

  it(
    "el perfil demo tiene que traer EXPO_PUBLIC_DEMO=1",
    async () => {
      const eas = clone();
      eas.build.demo.env = {
        APP_VARIANT: "demo",
      } as typeof GOOD.build.demo.env;
      const repo = await project(eas);

      const { code, stderr } = await run(["demo"], repo);

      expect(code).toBe(1);
      expect(stderr).toMatch(/EXPO_PUBLIC_DEMO/);
    },
    TIMEOUT,
  );

  it(
    "un perfil instalable sin APK o sin autoIncrement falla y explica por qué",
    async () => {
      const noApk = clone();
      delete (noApk.build.demo as Record<string, unknown>).android;
      const noIncrement = clone();
      delete (noIncrement.build.demo as Record<string, unknown>).autoIncrement;

      let repo = await project(noApk);
      let result = await run(["demo"], repo);
      expect(result.code).toBe(1);
      expect(result.stderr).toMatch(/apk/);
      await rm(dir, { recursive: true, force: true });

      repo = await project(noIncrement);
      result = await run(["demo"], repo);
      expect(result.code).toBe(1);
      expect(result.stderr).toMatch(/autoIncrement/);
    },
    TIMEOUT,
  );

  it(
    "sin appVersionSource remote, falla",
    async () => {
      const eas = clone();
      eas.cli = { version: ">= 16.0.0" } as typeof GOOD.cli;
      const repo = await project(eas);

      const { code, stderr } = await run(["demo"], repo);

      expect(code).toBe(1);
      expect(stderr).toMatch(/appVersionSource/);
    },
    TIMEOUT,
  );

  it(
    "una variable con nombre de secreto en env falla: los secretos van con eas env:create",
    async () => {
      const eas = clone();
      (eas.build.demo.env as Record<string, string>).SENTRY_AUTH_TOKEN = "x";
      const repo = await project(eas);

      const { code, stderr } = await run(["demo"], repo);

      expect(code).toBe(1);
      expect(stderr).toMatch(/SENTRY_AUTH_TOKEN/);
      expect(stderr).toMatch(/eas env:create/);
    },
    TIMEOUT,
  );

  it(
    "resuelve extends: un perfil hereda del otro",
    async () => {
      const eas = clone();
      (eas.build as Record<string, unknown>).demo = {
        extends: "production",
        env: { APP_VARIANT: "demo", EXPO_PUBLIC_DEMO: "1" },
      };
      const repo = await project(eas);

      const { code, stderr } = await run(["demo"], repo);

      expect(code, stderr).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "un perfil demo-* para TestFlight que extiende demo pasa: es demo y va por la tienda",
    async () => {
      const eas = clone();
      (eas.build as Record<string, unknown>)["demo-testflight"] = {
        extends: "demo",
        distribution: "store",
      };
      const repo = await project(eas);

      for (const args of [["demo-testflight"], []]) {
        const { code, stderr } = await run(args, repo);
        expect(code, `${args.join(" ")}: ${stderr}`).toBe(0);
      }
    },
    TIMEOUT,
  );

  it(
    "avisa cuando una variante va a la tienda sin ascAppId: eas submit crearía la app con el bundle de producción",
    async () => {
      // truckconnect-mobile, 2026-12-09: eas submit evalúa app.config sin el
      // env del perfil de build, creó la app de App Store Connect con el
      // bundle de producción y Apple descartó el build .demo sin mostrarlo.
      const eas = clone();
      (eas.build as Record<string, unknown>)["demo-testflight"] = {
        extends: "demo",
        distribution: "store",
      };
      let repo = await project(eas);
      let result = await run(["demo-testflight"], repo);
      expect(result.code, result.stderr).toBe(0);
      expect(result.stderr).toMatch(
        /demo-testflight: falta submit\.demo-testflight\.ios\.ascAppId/,
      );
      expect(result.stderr).toMatch(/New App/);
      await rm(dir, { recursive: true, force: true });

      (eas as Record<string, unknown>).submit = {
        "demo-testflight": { ios: { ascAppId: "1234567890" } },
      };
      repo = await project(eas);
      result = await run(["demo-testflight"], repo);
      expect(result.code, result.stderr).toBe(0);
      expect(result.stderr).not.toMatch(/ascAppId/);
    },
    TIMEOUT,
  );

  it(
    "un perfil demo-* sin EXPO_PUBLIC_DEMO=1 falla, y uno que solo empieza con demo no es demo",
    async () => {
      const eas = clone();
      (eas.build as Record<string, unknown>)["demo-ios"] = {
        distribution: "store",
        autoIncrement: true,
      };
      let repo = await project(eas);
      let result = await run(["demo-ios"], repo);
      expect(result.code).toBe(1);
      expect(result.stderr).toMatch(/demo-ios: falta env\.EXPO_PUBLIC_DEMO/);
      await rm(dir, { recursive: true, force: true });

      const other = clone();
      (other.build as Record<string, unknown>).demolition = {
        extends: "demo",
      };
      repo = await project(other);
      result = await run(["demolition"], repo);
      expect(result.code).toBe(1);
      expect(result.stderr).toMatch(/demolition: trae EXPO_PUBLIC_DEMO/);
    },
    TIMEOUT,
  );

  it(
    "un build de simulador no se instala en un iPhone: falla fuera de development",
    async () => {
      const eas = clone();
      (eas.build.demo as Record<string, unknown>).ios = { simulator: true };
      const repo = await project(eas);

      const { code, stderr } = await run(["demo"], repo);

      expect(code).toBe(1);
      expect(stderr).toMatch(/demo: ios\.simulator/);
    },
    TIMEOUT,
  );

  // mobile #224 (2026-12-18): la URL salía de las variables de EAS
  // (`environment`) y eas-check la exigía en eas.json; hubo que renombrar el
  // perfil a demo-* para pasar, y un demo-* exigía los datos de prueba.
  it(
    "un perfil con environment de EAS no necesita la URL en eas.json",
    async () => {
      const eas = clone();
      (eas.build as Record<string, unknown>)["street-testflight"] = {
        distribution: "store",
        autoIncrement: true,
        environment: "preview",
        env: {},
      };
      const repo = await project(eas);

      const { code, stderr } = await run(["street-testflight"], repo);

      expect(code, stderr).toBe(0);
      expect(stderr).toMatch(/eas env:list --environment preview/);
    },
    TIMEOUT,
  );

  it(
    "un demo-* con environment y sin EXPO_PUBLIC_DEMO es una demo contra la API real",
    async () => {
      const eas = clone();
      (eas.build as Record<string, unknown>)["demo-street"] = {
        distribution: "internal",
        autoIncrement: true,
        android: { buildType: "apk" },
        environment: "preview",
      };
      const repo = await project(eas);

      const { code, stderr } = await run(["demo-street"], repo);

      expect(code, stderr).toBe(0);
    },
    TIMEOUT,
  );

  it(
    "con environment, una URL fija en eas.json se sigue revisando",
    async () => {
      const eas = clone();
      (eas.build as Record<string, unknown>)["street"] = {
        distribution: "internal",
        autoIncrement: true,
        android: { buildType: "apk" },
        environment: "preview",
        env: { EXPO_PUBLIC_API_URL: "http://10.0.2.2:3000" },
      };
      const repo = await project(eas);

      const { code } = await run(["street"], repo);

      expect(code).toBe(1);
    },
    TIMEOUT,
  );
});
