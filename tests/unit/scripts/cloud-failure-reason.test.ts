import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

/**
 * cloud-failure-reason.sh lee la transcripción de una corrida fallida en la
 * nube y dice la causa cuando se reconoce. Con un token rechazado, Claude
 * terminó en 2 s con is_error, costo 0 y sin uso de modelo, y el comentario
 * listaba causas típicas sin nombrar el token (truckconnect-api #11,
 * 2026-12-06).
 */

const SCRIPT = pluginFile("scripts/cloud-failure-reason.sh");

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

async function transcript(content: unknown): Promise<string> {
  dir = await mkdtemp(path.join(tmpdir(), "cloud-reason-"));
  const file = path.join(dir, "claude-execution-output.json");
  await writeFile(file, JSON.stringify(content));
  return file;
}

function run(args: string[]): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [SCRIPT, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (c: Buffer) => (out += c.toString()));
    child.stderr.on("data", (c: Buffer) => (out += c.toString()));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out }));
  });
}

const REJECTED = {
  type: "result",
  subtype: "success",
  is_error: true,
  duration_ms: 2104,
  num_turns: 1,
  total_cost_usd: 0,
  modelUsage: {},
};

describe("cloud-failure-reason.sh", () => {
  it("con is_error, costo 0 y sin modelo, nombra el token y cómo cambiarlo", async () => {
    const file = await transcript([
      { type: "system", subtype: "init", model: "claude-sonnet-5-5" },
      REJECTED,
    ]);

    const { code, out } = await run([file, "CLAUDE_TOKEN_IVANS0198"]);

    expect(code).toBe(0);
    expect(out).toContain("CLAUDE_TOKEN_IVANS0198");
    expect(out).toMatch(/rechaz/);
    expect(out).toContain("claude setup-token");
    expect(out).toContain("gh secret set CLAUDE_TOKEN_IVANS0198");
  });

  it("calla si el agente sí trabajó antes de fallar", async () => {
    const file = await transcript([
      { ...REJECTED, num_turns: 40, total_cost_usd: 1.2 },
    ]);

    const { code, out } = await run([file, "CLAUDE_TOKEN_IVANS0198"]);

    expect(code).toBe(0);
    expect(out).toBe("");
  });

  it("calla sin transcripción o con una que no es JSON", async () => {
    expect((await run(["/no/existe.json", "X"])).out).toBe("");

    dir = await mkdtemp(path.join(tmpdir(), "cloud-reason-"));
    const bad = path.join(dir, "out.json");
    await writeFile(bad, "no es json");
    const { code, out } = await run([bad, "X"]);
    expect(code).toBe(0);
    expect(out).toBe("");
  });

  it("acepta un resultado suelto en vez de una lista", async () => {
    const file = await transcript(REJECTED);

    const { out } = await run([file, "ANTHROPIC_API_KEY"]);

    expect(out).toContain("ANTHROPIC_API_KEY");
  });
});
