import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import { REPO_ROOT, TEMPLATES_ROOT } from "../../support/plugin-paths";

/** El reusable workflow vive en el repo del plugin; el proyecto lo llama. */
const WORKFLOW_PATH = path.join(
  REPO_ROOT,
  ".github/workflows/visual-baselines.yml",
);
const CALLER_PATH = path.join(
  TEMPLATES_ROOT,
  ".github/workflows/visual-baselines.yml",
);

function parseCaller(): WorkflowFile {
  return load(readFileSync(CALLER_PATH, "utf8")) as WorkflowFile;
}

interface WorkflowStep {
  name?: string;
  uses?: string;
  with?: Record<string, unknown>;
  run?: string;
  if?: string;
  "continue-on-error"?: boolean;
}

interface WorkflowJob {
  if?: string;
  "timeout-minutes"?: number | string;
  needs?: string | string[];
  permissions?: Record<string, string>;
  steps: WorkflowStep[];
}

interface WorkflowFile {
  on: {
    push?: { branches?: string[] };
    pull_request?: { types?: string[] };
    workflow_dispatch?: {
      inputs?: Record<string, { required?: boolean }>;
    } | null;
  };
  permissions: Record<string, string>;
  jobs: Record<string, WorkflowJob>;
}

function parseWorkflow(): WorkflowFile {
  return load(readFileSync(WORKFLOW_PATH, "utf8")) as WorkflowFile;
}

function stepsOf(jobName: string): WorkflowStep[] {
  const job = parseWorkflow().jobs[jobName];
  if (!job) {
    throw new Error(`El workflow no declara el job "${jobName}".`);
  }
  return job.steps;
}

function runLines(jobName: string): string {
  return stepsOf(jobName)
    .map((step) => step.run ?? "")
    .join("\n");
}

describe("visual-baselines.yml", () => {
  // `accept` corre `npm ci` con el código de una rama: con la credencial
  // guardada por checkout, un postinstall podía empujar a main (revisión del
  // 2026-11-23).
  it("accept no deja la credencial en el checkout que corre el código de la rama", () => {
    const checkout = stepsOf("accept").find(
      (s) => s.uses?.startsWith("actions/checkout") && !s.with?.repository,
    );

    expect(checkout?.with?.["persist-credentials"]).toBe(false);
    expect(runLines("accept")).toMatch(
      /git push "https:\/\/x-access-token:\$\{GH_TOKEN\}@/,
    );
  });

  it("parsea como YAML válido", () => {
    expect(() => parseWorkflow()).not.toThrow();
  });

  it("corre en cada pull request, no sólo cuando alguien se acuerda", () => {
    const { on } = parseCaller();

    expect(on.pull_request?.types).toContain("opened");
    expect(on.pull_request?.types).toContain("synchronize");
  });

  it("compara la línea base en los pull requests", () => {
    expect(parseWorkflow().jobs.compare?.if).toContain("pull_request");
    expect(runLines("compare")).toMatch(/npx playwright test/);
  });

  it("no regenera ni reescribe la línea base durante un pull request", () => {
    const runs = runLines("compare");

    expect(runs).not.toMatch(/--update-snapshots/);
    expect(runs).not.toMatch(/git commit/);
    expect(runs).not.toMatch(/git push/);
  });

  it("no pide permiso de escritura para comparar, que es lo que un fork no puede dar", () => {
    const workflow = parseWorkflow();

    expect(workflow.permissions.contents).toBe("read");
    expect(workflow.jobs.compare?.permissions).toBeUndefined();
  });

  it("guarda el diff cuando la comparación falla, para que quede algo que mirar", () => {
    const artifact = stepsOf("compare").find((step) =>
      step.uses?.startsWith("actions/upload-artifact"),
    );

    expect(artifact).toBeDefined();
    expect(artifact?.if).toBe("failure()");
  });

  // Con el reporte HTML y un trace.zip por test, el artefacto llegó a 185 MB
  // y 4327 archivos: bajarlo tardaba minutos y los workers no abrían los
  // pares expected/actual (truckconnect-mobile #182, #183 y #206).
  it("el diff lleva solo las capturas, sin reporte HTML ni traces", () => {
    const artifact = stepsOf("compare").find((step) =>
      step.uses?.startsWith("actions/upload-artifact"),
    );
    const paths = String(artifact?.with?.path ?? "");

    expect(paths).toContain("test-results/**/*.png");
    expect(paths).not.toMatch(/playwright-report/);
    expect(paths).not.toMatch(/^\s*test-results\/\s*$/m);
  });

  // El PR declaraba a mano qué capturas cambiaban y se olvidaba de la mitad
  // (truckconnect-mobile #98, #102): la lista sale de lo que vio el job.
  it("cuando falla, lista en el resumen las capturas nuevas y las que cambiaron", () => {
    const steps = stepsOf("compare");
    const summary = steps.find((step) =>
      step.run?.includes("scripts/visual-summary.sh"),
    );
    const plugin = steps.find(
      (step) =>
        step.uses?.startsWith("actions/checkout") && step.with?.repository,
    );

    expect(summary?.if).toBe("failure()");
    expect(plugin?.if).toBe("failure()");
    expect(plugin?.with?.["persist-credentials"]).toBe(false);
    expect(steps.indexOf(plugin!)).toBeLessThan(steps.indexOf(summary!));
  });

  it("acepta una línea base nueva sólo cuando un humano lanza el workflow", () => {
    const accept = parseWorkflow().jobs.accept;

    expect(accept).toBeDefined();
    expect(accept?.if).toContain("workflow_dispatch");
    expect(accept?.permissions?.contents).toBe("write");
    expect(runLines("accept")).toMatch(/update-visual-baselines\.sh/);
    expect(runLines("accept")).toMatch(/git push/);
  });

  it("pide la corrida revisada antes de aceptar, para que no sea un botón a ciegas", () => {
    const dispatch = parseCaller().on.workflow_dispatch;

    expect(dispatch?.inputs?.reviewed_run_url?.required).toBe(true);
    // El reusable la recibe como input opcional (en un PR no hay), así que
    // el job accept la vuelve a exigir.
    expect(runLines("accept")).toMatch(/-z "\$REVIEWED_RUN_URL"/);
  });

  // admin #92 a #95: el accept regeneró y commiteó capturas que no estaban
  // en el visual-diff revisado (teléfono corrido 16 px, nadie lo vio).
  it("acepta solo las capturas del visual-diff de la corrida revisada", () => {
    const accept = parseWorkflow().jobs.accept!;
    const steps = stepsOf("accept");
    const keep = steps.find((s) =>
      (s.run ?? "").includes("keep-reviewed-baselines.sh"),
    );
    const commit = steps.find((s) => (s.run ?? "").includes("git commit"));

    expect(keep).toBeDefined();
    expect(keep!.run).toMatch(/gh run download "\$run_id" -n visual-diff/);
    expect(steps.indexOf(keep!)).toBeLessThan(steps.indexOf(commit!));
    expect(accept.permissions?.actions).toBe("read");
  });

  it("no pega la URL revisada dentro del script, donde podría inyectar comandos", () => {
    expect(runLines("accept")).not.toMatch(/\$\{\{\s*inputs\./);
  });

  it("no necesita ignorar sus propios commits, porque no los hace en un PR", () => {
    const source = readFileSync(WORKFLOW_PATH, "utf8");

    expect(source).not.toMatch(/github\.actor\s*!=/);
  });
});

describe("gate visual en main", () => {
  it("compara también en cada push a main, no sólo en pull requests", () => {
    const { on } = parseCaller();

    expect(on.push?.branches).toContain("main");
  });

  it("la comparación corre tanto en pull_request como en push", () => {
    const condition = parseWorkflow().jobs.compare?.if ?? "";

    expect(condition).toMatch(/pull_request/);
    expect(condition).toMatch(/push/);
  });

  it("el job que abre el incidente sólo corre en push y sólo cuando la comparación falló", () => {
    const job = parseWorkflow().jobs["report-incident"];

    expect(job).toBeDefined();
    expect(job?.needs).toContain("compare");
    expect(job?.if).toMatch(/push/);
    expect(job?.if).toMatch(/needs\.compare\.result\s*==\s*'failure'/);
    expect(job?.if).not.toMatch(/pull_request/);
  });

  it("el paso que abre el incidente invoca scripts/file-incident.sh, no gh issue create a pelo", () => {
    const runs = runLines("report-incident");

    expect(runs).toMatch(/report-visual-incident\.sh/);
    expect(runs).not.toMatch(/gh issue create/);
  });

  it("el job del incidente puede crear issues y leer el repo para el checkout", () => {
    const job = parseWorkflow().jobs["report-incident"];

    expect(job?.permissions?.issues).toBe("write");
    expect(job?.permissions?.contents).toBe("read");
  });

  it("el job del incidente corre aunque compare haya fallado, no sólo cuando compare tiene éxito", () => {
    const condition = parseWorkflow().jobs["report-incident"]?.if ?? "";

    expect(condition).toMatch(/always\(\)/);
  });

  it("avisa en el PR cuando accept empuja su commit", () => {
    const runs = runLines("accept");

    expect(runs).toMatch(/gh pr comment/);
  });

  // Un push con el token del job deja las corridas del commit en
  // action_required: una persona tenía que aprobarlas en cada historia.
  it("empuja con FABRICA_PUSH_TOKEN cuando el proyecto lo tiene, para que los checks arranquen solos", () => {
    const workflow = load(readFileSync(WORKFLOW_PATH, "utf8")) as {
      on: {
        workflow_call: { secrets: Record<string, { required?: boolean }> };
      };
    };
    const push = stepsOf("accept").find((s) => s.run?.includes("git push"));

    expect(workflow.on.workflow_call.secrets.FABRICA_PUSH_TOKEN?.required).toBe(
      false,
    );
    expect(JSON.stringify(push)).toContain(
      "secrets.FABRICA_PUSH_TOKEN || github.token",
    );
    expect(parseCaller().jobs.visual).toMatchObject({
      secrets: { FABRICA_PUSH_TOKEN: "${{ secrets.FABRICA_PUSH_TOKEN }}" },
    });
  });

  it("sin FABRICA_PUSH_TOKEN, el aviso del PR da el link para aprobar las corridas", () => {
    const runs = runLines("accept");

    expect(runs).toMatch(/\/pull\/\$\{?pr_number\}?\/checks/);
    expect(runs).toMatch(/FABRICA_PUSH_TOKEN/);
  });

  it("el job accept puede comentar en el PR", () => {
    const accept = parseWorkflow().jobs.accept;

    expect(accept?.permissions?.["pull-requests"]).toBe("write");
  });
});

// truckconnect-mobile #179: un PR que solo cambiaba un .md comparó todas
// las capturas (2026-12-04).
describe("visual-baselines.yml en un PR de documentación", () => {
  it("un job changes lo detecta y compare no corre", () => {
    const wf = parseWorkflow();
    const changes = wf.jobs.changes as WorkflowJob & {
      outputs?: Record<string, string>;
    };
    const run = changes.steps.map((s) => s.run ?? "").join("\n");
    const checkout = changes.steps.find((s) =>
      s.uses?.startsWith("actions/checkout@"),
    )!;

    expect(changes.outputs?.docs_only).toBeDefined();
    expect(checkout.with?.["fetch-depth"]).toBe(2);
    expect(run).toContain("docs-only.sh");
    expect(run).toContain("pull_request");
    expect(wf.jobs.compare!.needs).toContain("changes");
    expect(String(wf.jobs.compare!.if)).toContain(
      "needs.changes.outputs.docs_only != 'true'",
    );
  });

  it("aceptar capturas a mano sigue sin depender de changes", () => {
    const accept = parseWorkflow().jobs.accept!;

    expect(accept.needs ?? []).not.toContain("changes");
  });
});

// admin #98 (2026-12-26): el accept corrió casi 5 h. Hoy compare tarda unos
// 25 min y accept unos 40 en admin y mobile.
describe("visual-baselines.yml con tope de tiempo", () => {
  it("compare se corta a los 45 min salvo que el proyecto pida otro tope", () => {
    const compare = parseWorkflow().jobs.compare!;

    expect(String(compare["timeout-minutes"])).toBe(
      "${{ fromJSON(vars.FABRICA_VISUAL_COMPARE_MINUTES || '45') }}",
    );
  });

  it("accept se corta a los 90 min salvo que el proyecto pida otro tope", () => {
    const accept = parseWorkflow().jobs.accept!;

    expect(String(accept["timeout-minutes"])).toBe(
      "${{ fromJSON(vars.FABRICA_VISUAL_ACCEPT_MINUTES || '90') }}",
    );
  });

  it("accept pasa al script el máximo de errores que el proyecto fije", () => {
    const update = stepsOf("accept").find(
      (s) => s.name === "Regenera la línea base",
    ) as WorkflowStep & {
      env?: Record<string, string>;
    };

    expect(update.env?.FABRICA_VISUAL_MAX_FAILURES).toBe(
      "${{ vars.FABRICA_VISUAL_MAX_FAILURES }}",
    );
  });
});
