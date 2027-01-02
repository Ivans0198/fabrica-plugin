import { spawn, spawnSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PLUGIN_ROOT } from "../../support/plugin-paths";

// Bitácora TruckConnect, punto 17: después del admin #88 (2026-12-27) la
// demo no tenía feriados porque el deploy no corría el seed, y cada deploy
// era una receta a mano (build, migrar, reiniciar, probar). fabrica-demo-deploy
// corre los pasos de factory.json → demo en orden y espera a que la demo
// responda.
const BIN = path.join(PLUGIN_ROOT, "bin/fabrica-demo-deploy");
const TIMEOUT_MS = 30_000;

describe("fabrica-demo-deploy", () => {
  let dir = "";
  let server: Server | undefined;

  afterEach(async () => {
    if (server) await new Promise((r) => server!.close(r));
    server = undefined;
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = "";
  });

  async function project(demo: object, gitignore = ".demo.env\n") {
    dir = await mkdtemp(path.join(tmpdir(), "fabrica-demo-"));
    spawnSync("git", ["init", "-q"], { cwd: dir });
    await writeFile(path.join(dir, ".gitignore"), gitignore);
    await writeFile(
      path.join(dir, "record.js"),
      `require("fs").appendFileSync("steps.log", process.argv.slice(2).join(" ") + " DB=" + (process.env.DEMO_DB ?? "") + "\\n");\n`,
    );
    await writeFile(
      path.join(dir, "factory.json"),
      JSON.stringify({ stack: "node-ts", commands: {}, demo }),
    );
  }

  function run(env: Record<string, string> = {}): Promise<{
    code: number | null;
    out: string;
  }> {
    return new Promise((resolve) => {
      const child = spawn("bash", [BIN], {
        cwd: dir,
        env: { ...process.env, FABRICA_DEMO_WAIT: "5", ...env },
      });
      let out = "";
      child.stdout.on("data", (c: Buffer) => (out += c.toString()));
      child.stderr.on("data", (c: Buffer) => (out += c.toString()));
      child.on("close", (code) => resolve({ code, out }));
    });
  }

  async function steps(): Promise<string[]> {
    try {
      return (await readFile(path.join(dir, "steps.log"), "utf8"))
        .trim()
        .split("\n");
    } catch {
      return [];
    }
  }

  async function listen(status: number): Promise<string> {
    server = createServer((req, res) => {
      res.statusCode = req.url === "/health" ? status : 404;
      res.end("ok");
    });
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it(
    "corre los pasos en orden con las variables del envFile y espera a la demo",
    async () => {
      const url = await listen(200);
      await project({
        url,
        healthPath: "/health",
        envFile: ".demo.env",
        steps: [
          ["node", "record.js", "build"],
          ["node", "record.js", "migrate"],
          ["node", "record.js", "seed"],
        ],
      });
      await writeFile(
        path.join(dir, ".demo.env"),
        "# secretos de la demo\nDEMO_DB='postgres://x'\n",
      );

      const { code, out } = await run();

      expect(code, out).toBe(0);
      expect(await steps()).toEqual([
        "build DB=postgres://x",
        "migrate DB=postgres://x",
        "seed DB=postgres://x",
      ]);
      expect(out).toContain(url);
      expect(out).not.toContain("postgres://x");
    },
    TIMEOUT_MS,
  );

  it(
    "para en el primer paso que falla",
    async () => {
      await project({
        steps: [
          ["node", "record.js", "build"],
          ["node", "-e", "process.exit(3)"],
          ["node", "record.js", "seed"],
        ],
      });

      const { code, out } = await run();

      expect(code).not.toBe(0);
      expect(await steps()).toEqual(["build DB="]);
      expect(out).toMatch(/paso 2/);
    },
    TIMEOUT_MS,
  );

  it(
    "se niega a cargar un envFile que git no ignora",
    async () => {
      await project(
        { envFile: ".demo.env", steps: [["node", "record.js", "build"]] },
        "",
      );
      await writeFile(path.join(dir, ".demo.env"), "DEMO_DB=x\n");

      const { code, out } = await run();

      expect(code).not.toBe(0);
      expect(out).toMatch(/\.gitignore/);
      expect(await steps()).toEqual([]);
    },
    TIMEOUT_MS,
  );

  it(
    "falla si la demo no responde bien después de los pasos",
    async () => {
      const url = await listen(503);
      await project({
        url,
        healthPath: "/health",
        steps: [["node", "record.js", "build"]],
      });

      const { code, out } = await run({ FABRICA_DEMO_WAIT: "2" });

      expect(code).not.toBe(0);
      expect(out).toMatch(/no respondió/);
    },
    TIMEOUT_MS,
  );

  it(
    "sin demo en factory.json dice qué poner",
    async () => {
      dir = await mkdtemp(path.join(tmpdir(), "fabrica-demo-"));
      spawnSync("git", ["init", "-q"], { cwd: dir });
      await writeFile(
        path.join(dir, "factory.json"),
        JSON.stringify({ stack: "node-ts", commands: {} }),
      );

      const { code, out } = await run();

      expect(code).not.toBe(0);
      expect(out).toMatch(/demo/);
      expect(out).toMatch(/steps/);
    },
    TIMEOUT_MS,
  );
});

describe("la demo en el manual y en las tareas", () => {
  it("el manual explica demo.steps y el seed en cada deploy", async () => {
    const manual = (
      await readFile(
        path.join(PLUGIN_ROOT, "docs/MANUAL-DE-LA-FABRICA.md"),
        "utf8",
      )
    ).replace(/\s+/g, " ");
    expect(manual).toContain("fabrica-demo-deploy");
    expect(manual).toContain('"steps"');
    expect(manual).toMatch(/seed va en cada deploy/);
  });

  it("la tarea del quickstart corre contra la demo", async () => {
    const template = await readFile(
      path.join(PLUGIN_ROOT, "speckit-overrides/tasks-template.md"),
      "utf8",
    );
    expect(template).toMatch(
      /quickstart\.md validation against the demo: `fabrica-demo-deploy` first/,
    );
  });
});
