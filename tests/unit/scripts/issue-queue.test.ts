import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pluginFile } from "../../support/plugin-paths";

/**
 * Los comandos de la cola que usa la sesión interactiva: fabrica-next-issue,
 * fabrica-claim, fabrica-release y fabrica-check-done. Llevan a comandos las
 * garantías que antes solo daba process-backlog.sh, para que no dependan de
 * que el modelo se acuerde.
 */

const ISSUE_QUEUE = pluginFile("scripts/issue-queue.sh");
const TIMEOUT = 20_000;

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function run(
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [ISSUE_QUEUE, ...args], {
      cwd,
      env,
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

function git(cwd: string, script: string): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", ["-c", script], {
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

/**
 * Un `gh` de mentira que anota cada llamada y contesta según variables:
 * FAKE_PENDING (números de la cola), FAKE_LABELS_<N> (etiquetas de N),
 * FAKE_STATE_<N> (estado de N), FAKE_OTHERS (assignees ajenos) y
 * FAKE_PR_COUNT (PRs con "Closes #N"). FAKE_FAIL_LIST, FAKE_FAIL_VIEW_<N> y
 * FAKE_FAIL_EDIT hacen fallar esas llamadas, como con la red caída.
 */
async function installFakeGh(dir: string): Promise<string> {
  const binDir = path.join(dir, "stub-bin");
  await mkdir(binDir, { recursive: true });
  const log = path.join(dir, "gh-calls.log");
  await writeFile(
    path.join(binDir, "gh"),
    `#!/usr/bin/env bash
echo "$@" >> "${log}"
case "$1 $2" in
  "issue list") [ -n "\${FAKE_FAIL_LIST:-}" ] && exit 1 ;;
  "issue view") var="FAKE_FAIL_VIEW_$3"; [ -n "\${!var:-}" ] && exit 1 ;;
  "issue edit") [ -n "\${FAKE_FAIL_EDIT:-}" ] && exit 1 ;;
esac
case "$1 $2" in
  "api user") echo "\${FAKE_ME-tester}" ;;
  "issue list")
    # FAKE_OUTSIDE: las abiertas que no están en la cola ("N etiquetas").
    case "$*" in *number,labels*) printf '%s\n' "\${FAKE_OUTSIDE:-}" | sed '/^$/d'; exit 0 ;; esac
    for n in \${FAKE_PENDING:-}; do echo "$n"; done ;;
  "issue view")
    n="$3"; shift 3
    case "$*" in
      *comments*) echo "\${FAKE_ISSUE_VIEW_JSON:-{\}}" ;;
      *labels*) var="FAKE_LABELS_$n"; for l in \${!var:-}; do echo "$l"; done ;;
      *assignees*) echo "\${FAKE_OTHERS:-0}" ;;
      *state*) var="FAKE_STATE_$n"; echo "\${!var:-OPEN}" ;;
    esac ;;
  "pr list")
    case "$*" in *--head*) echo "\${FAKE_HEAD_PR:-}"; exit 0 ;; esac
    # La búsqueda de GitHub tarda en ver un PR recién abierto: con
    # FAKE_SEARCH_LAG, --search todavía no lo encuentra y la lista sí.
    # FAKE_PR_JSON: los PRs como los da gh, filtrados con el --jq de verdad.
    if [ -n "\${FAKE_PR_JSON:-}" ]; then
      expr=""; prev=""
      for a in "$@"; do [ "$prev" = --jq ] && expr="$a"; prev="$a"; done
      jq -r "$expr" <<<"$FAKE_PR_JSON"; exit $?
    fi
    case "$*" in
      *--search*) if [ -n "\${FAKE_SEARCH_LAG:-}" ]; then echo 0; else echo "\${FAKE_PR_COUNT:-0}"; fi ;;
      *) echo "\${FAKE_PR_COUNT:-0}" ;;
    esac ;;
  "pr merge") [ -n "\${FAKE_FAIL_MERGE:-}" ] && { echo "no se pudo mergear" >&2; exit 1; } ;;
  "pr view")
    # FAKE_PR_VIEW_JSON: commits, comentarios y revisiones del PR, como gh.
    case "$*" in *comments*) echo "\${FAKE_PR_VIEW_JSON:-{\}}"; exit 0 ;; esac
    echo "main abc123"; exit 0 ;;
  "api repos/{owner}/{repo}/pulls/"*"/comments") echo "\${FAKE_INLINE_JSON:-[]}"; exit 0 ;;
  "pr diff") printf '%s\n' "\${FAKE_DIFF:-}"; exit 0 ;;
  "pr checks")
    # FAKE_CHECKS: lo que contesta cada llamada, en orden (0 pasa, 1 falla,
    # 8 pendiente, none sin checks, error sin permiso, skip solo saltados,
    # 0b pasa con un check más que 0); la última se repite.
    # Con --json, como gh: los checks con su bucket, y el mismo código.
    f="${log}.checks"; i=$(cat "$f" 2>/dev/null || echo 0); echo $((i + 1)) > "$f"
    codes=(\${FAKE_CHECKS:-0}); rc="\${codes[$i]:-\${codes[\${#codes[@]}-1]}}"
    case "$rc" in
      none) echo "no checks reported on the 'impl-5' branch" >&2; exit 1 ;;
      error) echo "GraphQL: Resource not accessible by integration (repository.pullRequest.statusCheckRollup)" >&2; exit 1 ;;
      0) echo '[{"bucket":"pass"},{"bucket":"skipping"}]' ;;
      skip) echo '[{"bucket":"skipping"}]'; rc=0 ;;
      0b) echo '[{"bucket":"pass"},{"bucket":"pass"},{"bucket":"skipping"}]'; rc=0 ;;
      1) echo '[{"bucket":"pass"},{"bucket":"fail"}]' ;;
      8) echo '[{"bucket":"pass"},{"bucket":"pending"}]' ;;
    esac
    exit "$rc" ;;
  "api repos/{owner}/{repo}/compare/main...abc123") echo "\${FAKE_BEHIND:-0}"; exit 0 ;;
esac
exit 0
`,
  );
  await chmod(path.join(binDir, "gh"), 0o755);
  await writeFile(log, "");
  return binDir;
}

describe("comandos de la cola", () => {
  let dir = "";

  afterEach(async () => {
    if (dir) {
      await rm(dir, { recursive: true, force: true });
      dir = "";
    }
  });

  /** Un proyecto con la configuración de la fábrica commiteada. */
  async function project(): Promise<{ repo: string; env: NodeJS.ProcessEnv }> {
    dir = await mkdtemp(path.join(tmpdir(), "fabrica-cola-"));
    const repo = path.join(dir, "repo");
    await mkdir(repo);
    await writeFile(path.join(repo, "factory.json"), "{}\n");
    await writeFile(path.join(repo, "CLAUDE.md"), "# proyecto\n");
    await git(
      repo,
      "git init -q -b main && git config user.email t@t.com && git config user.name t && git add -A && git commit -q -m inicial",
    );
    const binDir = await installFakeGh(dir);
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${binDir}${path.delimiter}${process.env.PATH}`,
    };
    // El CI del plugin corre en GitHub Actions: sin esto, fabrica-claim
    // tomaría el camino de la nube en todos los tests.
    delete env.GITHUB_ACTIONS;
    return { repo, env };
  }

  const calls = () => readFile(path.join(dir, "gh-calls.log"), "utf8");

  it(
    "fabrica-next-issue da la primera issue de la cola que no está bloqueada",
    async () => {
      const { repo, env } = await project();

      const { code, stdout } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "3 4",
        FAKE_LABELS_3: "blocked-by-9",
        FAKE_STATE_9: "OPEN",
      });

      expect(code).toBe(0);
      expect(stdout.trim()).toBe("4");
    },
    TIMEOUT,
  );

  // La nube y el local actúan como la misma persona, así que el reclamo por
  // assignee no los separa: el local tomó la issue que era de la nube
  // (fabrica-prueba #25, 2026-11-22). ready-for-dev es el carril de la nube.
  it(
    "fabrica-next-issue se salta las issues con ready-for-dev, que son de la nube",
    async () => {
      const { repo, env } = await project();

      const { code, stdout } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "3 4",
        FAKE_LABELS_3: "pending ready-for-dev",
      });

      expect(code).toBe(0);
      expect(stdout.trim()).toBe("4");
    },
    TIMEOUT,
  );

  // truckconnect-api #13 (2026-12-06): la issue tenía pending y ready-for-dev,
  // el local la saltó y dijo solo "Backlog empty". La persona no supo que
  // estaba en la nube.
  it(
    "fabrica-next-issue nombra las issues que saltó por ser de la nube",
    async () => {
      const { repo, env } = await project();

      const { code, stdout, stderr } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "13",
        FAKE_LABELS_13: "pending ready-for-dev",
      });

      expect(code).toBe(1);
      expect(stdout.trim()).toBe("");
      expect(stderr).toMatch(/#13/);
      expect(stderr).toMatch(/ready-for-dev/);
      expect(stderr).toMatch(/nube/);
    },
    TIMEOUT,
  );

  // truckconnect-admin (2026-12-18): seis issues abiertas sin pending y el
  // backlog dijo solo "No hay issues elegibles". La persona no supo por qué.
  it(
    "fabrica-next-issue nombra las abiertas que no están en la cola",
    async () => {
      const { repo, env } = await project();

      const { code, stderr } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "",
        FAKE_OUTSIDE: "42\n43",
      });

      expect(code).toBe(1);
      expect(stderr).toMatch(/#42 #43/);
      expect(stderr).toMatch(/sin pending/);
    },
    TIMEOUT,
  );

  // admin #121 (2026-12-31): la cola quedaba "vacía" con issues pending
  // esperando un merge, sin decir cuáles ni de qué dependían.
  it(
    "fabrica-next-issue nombra las pending bloqueadas y de qué dependen",
    async () => {
      const { repo, env } = await project();

      const { code, stderr } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "3",
        FAKE_LABELS_3: "pending blocked-by-9",
        FAKE_STATE_9: "OPEN",
      });

      expect(code).toBe(1);
      expect(stderr).toMatch(/#3 \(espera #9\)/);
    },
    TIMEOUT,
  );

  // truckconnect-api #84 (2026-12-08): para retrabajar una sola issue sin que
  // el lote tomara otra de la cola, hubo que usar ONLY_MINE porque era la
  // única asignada. ONLY_ISSUE=N lo dice directo.
  it(
    "con ONLY_ISSUE, fabrica-next-issue da solo esa issue aunque haya otras antes",
    async () => {
      const { repo, env } = await project();

      const { code, stdout } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "3 4 5",
        ONLY_ISSUE: "5",
      });

      expect(code).toBe(0);
      expect(stdout.trim()).toBe("5");
    },
    TIMEOUT,
  );

  it(
    "con ONLY_ISSUE, si esa issue no está en la cola no da otra y dice por qué",
    async () => {
      const { repo, env } = await project();

      const { code, stdout, stderr } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "3 4",
        ONLY_ISSUE: "7",
      });

      expect(code).toBe(1);
      expect(stdout.trim()).toBe("");
      expect(stderr).toMatch(/#7/);
      expect(stderr).toMatch(/pending/);
    },
    TIMEOUT,
  );

  it(
    "con ONLY_ISSUE, una issue bloqueada no se toma",
    async () => {
      const { repo, env } = await project();

      const { stdout } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "3 4",
        FAKE_LABELS_4: "pending blocked-by-9",
        FAKE_STATE_9: "OPEN",
        ONLY_ISSUE: "4",
      });

      expect(stdout.trim()).toBe("");
    },
    TIMEOUT,
  );

  it(
    "fabrica-next-issue no habla de la nube si tomó una issue",
    async () => {
      const { repo, env } = await project();

      const { stdout, stderr } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "3 4",
        FAKE_LABELS_3: "pending ready-for-dev",
      });

      expect(stdout.trim()).toBe("4");
      expect(stderr).not.toMatch(/nube/);
    },
    TIMEOUT,
  );

  // Revisión del 2026-11-23: con gh caído, una issue bloqueada parecía libre
  // y una cola ilegible se leía como vacía.
  it(
    "fabrica-next-issue sale con 3 si gh no puede listar la cola, en vez de darla por vacía",
    async () => {
      const { repo, env } = await project();

      const { code, stderr } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "3",
        FAKE_FAIL_LIST: "1",
      });

      expect(code).toBe(3);
      expect(stderr).toMatch(/no pude/i);
    },
    TIMEOUT,
  );

  it.each([
    [
      "el estado de su bloqueo",
      { FAKE_LABELS_3: "blocked-by-9", FAKE_FAIL_VIEW_9: "1" },
    ],
    ["sus etiquetas", { FAKE_FAIL_VIEW_3: "1" }],
  ])(
    "fabrica-next-issue no da por libre una issue si no puede leer %s",
    async (_caso, fake) => {
      const { repo, env } = await project();

      const { stdout } = await run(["next"], repo, {
        ...env,
        FAKE_PENDING: "3",
        ...fake,
      });

      expect(stdout.trim()).toBe("");
    },
    TIMEOUT,
  );

  // La nube y el local actúan como la misma cuenta: el assignee no los
  // separa, pero in-progress dice que alguien ya la está trabajando.
  it(
    "fabrica-claim no toma una issue que ya está en curso, sin asignársela",
    async () => {
      const { repo, env } = await project();

      const { code, stderr } = await run(["claim", "5"], repo, {
        ...env,
        FAKE_LABELS_5: "in-progress",
      });

      expect(code).toBe(2);
      expect(stderr).toMatch(/en curso/);
      expect(stderr).toMatch(/fabrica-release 5 --pending/);
      expect(await calls()).not.toMatch(/issue edit 5 --add-assignee/);
    },
    TIMEOUT,
  );

  it(
    "fabrica-claim no sigue si no pudo asignarse la issue",
    async () => {
      const { repo, env } = await project();

      const { code } = await run(["claim", "5"], repo, {
        ...env,
        FAKE_FAIL_EDIT: "1",
      });

      expect(code).not.toBe(0);
      expect(await calls()).not.toMatch(/--add-label in-progress/);
    },
    TIMEOUT,
  );

  // En la nube, el token de la App no puede asignar ("Assigning agents is not
  // supported with GitHub App installation tokens", fabrica-prueba #36,
  // 2026-11-23), y no hace falta: fabrica-eligible ya se la asignó a quien
  // puso la etiqueta.
  it(
    "en la nube, fabrica-claim no depende de poder asignarse la issue",
    async () => {
      const { repo, env } = await project();

      const { code, stderr } = await run(["claim", "5"], repo, {
        ...env,
        GITHUB_ACTIONS: "true",
        FAKE_FAIL_EDIT: "1",
      });

      expect(code, stderr).toBe(0);
      expect(await calls()).not.toMatch(/issue edit 5 --add-assignee/);
    },
    TIMEOUT,
  );

  it(
    "en la nube, fabrica-claim tampoco toma una issue en curso",
    async () => {
      const { repo, env } = await project();

      const { code } = await run(["claim", "5"], repo, {
        ...env,
        GITHUB_ACTIONS: "true",
        FAKE_LABELS_5: "in-progress",
        // El token de la App no puede leer `gh api user`: ME queda vacío.
        FAKE_ME: "",
      });

      expect(code).toBe(2);
    },
    TIMEOUT,
  );

  it(
    "fabrica-next-issue sale con 1 si no hay ninguna elegible",
    async () => {
      const { repo, env } = await project();

      const { code, stdout } = await run(["next"], repo, env);

      expect(code).toBe(1);
      expect(stdout).toBe("");
    },
    TIMEOUT,
  );

  it(
    "fabrica-claim reclama la issue, crea su worktree en impl-N con los .env locales e imprime la ruta",
    async () => {
      const { repo, env } = await project();
      await writeFile(path.join(repo, ".env.local"), "SECRETO=1\n");

      const { code, stdout } = await run(["claim", "5"], repo, env);

      expect(code).toBe(0);
      const worktree = stdout.trim().split("\n").pop()!;
      expect(worktree).toBe(path.join(repo, ".claude/worktrees/impl-5"));
      const branch = await git(worktree, "git branch --show-current");
      expect(branch.stdout.trim()).toBe("impl-5");
      expect(existsSync(path.join(worktree, ".env.local"))).toBe(true);
      const log = await calls();
      expect(log).toMatch(/issue edit 5 --add-assignee @me/);
      expect(log).toMatch(
        /issue edit 5 --add-label in-progress --remove-label pending/,
      );
    },
    TIMEOUT,
  );

  // fabrica-backlog ya reclamó la issue y preparó el worktree antes de lanzar
  // al worker, y el prompt le pide `fabrica-claim N`: respondía "ya en curso"
  // (truckconnect-mobile #5) o se negaba porque main había cambiado mientras
  // tanto (#6, 2026-11-26).
  it(
    "fabrica-claim dentro de un worker ya reclamado solo imprime la ruta",
    async () => {
      const { repo, env } = await project();
      await git(repo, "git worktree add -q -b impl-5 .claude/worktrees/impl-5");

      const { code, stdout, stderr } = await run(["claim", "5"], repo, {
        ...env,
        FABRICA_CLAIMED: "5",
        FAKE_LABELS_5: "in-progress",
      });

      expect(code, stderr).toBe(0);
      expect(stdout.trim()).toBe(path.join(repo, ".claude/worktrees/impl-5"));
      expect(await calls()).not.toMatch(/issue edit/);
    },
    TIMEOUT,
  );

  it(
    "FABRICA_CLAIMED de otra issue no salta el reclamo",
    async () => {
      const { repo, env } = await project();

      const { code } = await run(["claim", "5"], repo, {
        ...env,
        FABRICA_CLAIMED: "6",
        FAKE_LABELS_5: "in-progress",
      });

      expect(code).toBe(2);
    },
    TIMEOUT,
  );

  // Tres veces en truckconnect-mobile (impl-129, impl-131, impl-157) la
  // carpeta del worktree siguió ahí pero su registro en .git/worktrees/ se
  // perdió: git no la reconocía, Claude Code no encontraba el proyecto y el
  // worker corría sin el plugin (sin fabrica-* ni el revisor).
  describe("worktree que perdió su registro", () => {
    async function brokenWorktree(repo: string): Promise<string> {
      const worktree = path.join(repo, ".claude/worktrees/impl-5");
      await git(
        repo,
        "git worktree add -q -b impl-5 .claude/worktrees/impl-5 && " +
          "cd .claude/worktrees/impl-5 && echo cambio >> CLAUDE.md && " +
          "git commit -qam avance && echo sin-commit >> CLAUDE.md && " +
          "echo nuevo > nuevo.txt",
      );
      await rm(path.join(repo, ".git/worktrees/impl-5"), {
        recursive: true,
        force: true,
      });
      return worktree;
    }

    it(
      "fabrica-claim lo vuelve a registrar sin perder los cambios sin commit",
      async () => {
        const { repo, env } = await project();
        const worktree = await brokenWorktree(repo);

        const { code, stdout, stderr } = await run(["claim", "5"], repo, env);

        expect(code, stderr).toBe(0);
        expect(stdout.trim().split("\n").pop()).toBe(worktree);
        expect(stderr).toMatch(/registro/);
        const branch = await git(worktree, "git branch --show-current");
        expect(branch.stdout.trim()).toBe("impl-5");
        const status = await git(worktree, "git status --short");
        expect(status.stdout.split("\n").filter(Boolean).sort()).toEqual([
          " M CLAUDE.md",
          "?? nuevo.txt",
        ]);
        const log = await git(worktree, "git log -1 --format=%s");
        expect(log.stdout.trim()).toBe("avance");
      },
      TIMEOUT,
    );

    it(
      "sin la rama impl-N no la puede registrar: falla y deja la carpeta como estaba",
      async () => {
        const { repo, env } = await project();
        const worktree = await brokenWorktree(repo);
        await git(repo, "git branch -D impl-5");

        const { code, stderr } = await run(["claim", "5"], repo, env);

        expect(code).not.toBe(0);
        expect(stderr).toMatch(/impl-5/);
        expect(await readFile(path.join(worktree, "nuevo.txt"), "utf8")).toBe(
          "nuevo\n",
        );
      },
      TIMEOUT,
    );
  });

  // Devuelta a la cola con un pedido en el PR, el worker vio el PR con
  // Closes #16 y paró en un minuto: "ya estaba implementada"
  // (truckconnect-mobile #16, 2026-11-26).
  // Retomada de needs-human sin PR, el worker no vio lo que la persona pidió
  // en la issue: solo leía los comentarios del PR (truckconnect-mobile #158,
  // 2026-12-02). Hubo que abrir el PR a mano para pedírselo ahí.
  describe("lo pedido en la issue", () => {
    const ISSUE_VIEW = JSON.stringify({
      comments: [
        {
          createdAt: "2026-11-26T10:30:00Z",
          author: { login: "ivan" },
          body: "viejo, de antes del último commit",
        },
        {
          createdAt: "2026-11-26T12:00:00Z",
          author: { login: "ivan" },
          body: "Falta el 401 en la fila del login",
        },
        {
          createdAt: "2026-11-26T12:05:00Z",
          author: { login: "ivan" },
          body: "🤖 **Necesita a una persona.** tres rondas",
        },
        {
          createdAt: "2026-11-26T12:06:00Z",
          author: { login: "github-actions" },
          body: "etiquetas limpiadas",
        },
      ],
    });

    async function branchWithCommit(repo: string): Promise<void> {
      await git(
        repo,
        "git worktree add -q -b impl-5 .claude/worktrees/impl-5 && cd .claude/worktrees/impl-5 && " +
          "GIT_COMMITTER_DATE=2026-11-26T11:00:00Z git commit -q --allow-empty -m avance",
      );
    }

    it(
      "el worker ya reclamado ve los comentarios de la issue posteriores al último commit de impl-N",
      async () => {
        const { repo, env } = await project();
        await branchWithCommit(repo);

        const { code, stderr } = await run(["claim", "5"], repo, {
          ...env,
          FABRICA_CLAIMED: "5",
          FAKE_ISSUE_VIEW_JSON: ISSUE_VIEW,
        });

        expect(code, stderr).toBe(0);
        expect(stderr).toMatch(/issue #5/);
        expect(stderr).toContain("Falta el 401 en la fila del login");
        expect(stderr).not.toContain("viejo, de antes del último commit");
        expect(stderr).not.toContain("Necesita a una persona");
        expect(stderr).not.toContain("etiquetas limpiadas");
      },
      TIMEOUT,
    );

    it(
      "sin rama impl-N (issue nueva) no dice nada",
      async () => {
        const { repo, env } = await project();

        const { code, stderr } = await run(["claim", "5"], repo, {
          ...env,
          FAKE_ISSUE_VIEW_JSON: ISSUE_VIEW,
        });

        expect(code, stderr).toBe(0);
        expect(stderr).not.toContain("Falta el 401");
      },
      TIMEOUT,
    );
  });

  describe("lo pedido en el PR abierto", () => {
    const PR_VIEW = JSON.stringify({
      commits: [
        { committedDate: "2026-11-26T10:00:00Z" },
        { committedDate: "2026-11-26T11:00:00Z" },
      ],
      comments: [
        {
          createdAt: "2026-11-26T10:30:00Z",
          author: { login: "ivan" },
          body: "viejo, ya atendido",
        },
        {
          createdAt: "2026-11-26T12:00:00Z",
          author: { login: "ivan" },
          body: "En el emulador falla MessageEvent",
        },
        {
          createdAt: "2026-11-26T12:05:00Z",
          author: { login: "github-actions" },
          body: "checks en verde",
        },
      ],
      reviews: [
        {
          submittedAt: "2026-11-26T12:10:00Z",
          author: { login: "ivan" },
          state: "CHANGES_REQUESTED",
          body: "Saca msw del nativo",
        },
        {
          submittedAt: "2026-11-26T12:11:00Z",
          author: { login: "ivan" },
          state: "COMMENTED",
          body: "",
        },
      ],
    });
    const INLINE = JSON.stringify([
      {
        created_at: "2026-11-26T12:20:00Z",
        user: { login: "ivan" },
        path: "index.js",
        line: 4,
        body: "esto solo en __DEV__",
      },
      {
        created_at: "2026-11-26T09:00:00Z",
        user: { login: "ivan" },
        path: "a.ts",
        line: 1,
        body: "anterior",
      },
    ]);

    it(
      "fabrica-claim muestra lo que se pidió después del último commit",
      async () => {
        const { repo, env } = await project();

        const { code, stdout, stderr } = await run(["claim", "5"], repo, {
          ...env,
          FAKE_HEAD_PR: "17",
          FAKE_PR_VIEW_JSON: PR_VIEW,
          FAKE_INLINE_JSON: INLINE,
        });

        expect(code, stderr).toBe(0);
        expect(stdout.trim().split("\n").pop()).toBe(
          path.join(repo, ".claude/worktrees/impl-5"),
        );
        expect(stderr).toMatch(/PR #17/);
        expect(stderr).toMatch(/no está hecha/);
        expect(stderr).toContain("En el emulador falla MessageEvent");
        expect(stderr).toContain("Saca msw del nativo");
        expect(stderr).toContain("index.js:4");
        expect(stderr).toContain("esto solo en __DEV__");
        expect(stderr).not.toContain("viejo, ya atendido");
        expect(stderr).not.toContain("anterior");
        expect(stderr).not.toContain("checks en verde");
        // El pedido sale antes que lo de la revisión en el código, por hora.
        expect(stderr.indexOf("MessageEvent")).toBeLessThan(
          stderr.indexOf("__DEV__"),
        );
      },
      TIMEOUT,
    );

    it(
      "también en el worker ya reclamado",
      async () => {
        const { repo, env } = await project();
        await git(
          repo,
          "git worktree add -q -b impl-5 .claude/worktrees/impl-5",
        );

        const { stderr } = await run(["claim", "5"], repo, {
          ...env,
          FABRICA_CLAIMED: "5",
          FAKE_HEAD_PR: "17",
          FAKE_PR_VIEW_JSON: PR_VIEW,
        });

        expect(stderr).toContain("Saca msw del nativo");
      },
      TIMEOUT,
    );

    it(
      "sin PR abierto, o sin nada nuevo, no dice nada",
      async () => {
        const { repo, env } = await project();
        const nothingNew = JSON.stringify({
          commits: [{ committedDate: "2026-11-26T13:00:00Z" }],
          comments: [
            {
              createdAt: "2026-11-26T12:00:00Z",
              author: { login: "ivan" },
              body: "atendido",
            },
          ],
          reviews: [],
        });

        for (const extra of [
          {},
          { FAKE_HEAD_PR: "17", FAKE_PR_VIEW_JSON: nothingNew },
        ]) {
          const { code, stderr } = await run(["claim", "5"], repo, {
            ...env,
            ...extra,
          });
          expect(code, stderr).toBe(0);
          expect(stderr).not.toMatch(/PR #17/);
        }
      },
      TIMEOUT,
    );
  });

  // Un worktree nuevo no trae node_modules: sin dependencias fallaban todas
  // las pruebas y el worker gastaba tiempo en descubrirlo (refastidioso #8).
  it(
    "fabrica-claim instala las dependencias con commands.install en el worktree nuevo",
    async () => {
      const { repo, env } = await project();
      await writeFile(
        path.join(repo, "factory.json"),
        JSON.stringify({
          commands: {
            install: [
              "node",
              "-e",
              "require('fs').writeFileSync('instalado', process.cwd())",
            ],
          },
        }),
      );
      await git(repo, "git commit -qam install");

      const { code, stdout, stderr } = await run(["claim", "5"], repo, env);

      expect(code, stderr).toBe(0);
      const worktree = stdout.trim().split("\n").pop()!;
      expect(worktree).toBe(path.join(repo, ".claude/worktrees/impl-5"));
      expect(existsSync(path.join(worktree, "instalado"))).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "fabrica-claim avisa y sigue si commands.install falla",
    async () => {
      const { repo, env } = await project();
      await writeFile(
        path.join(repo, "factory.json"),
        JSON.stringify({
          commands: { install: ["node", "-e", "process.exit(1)"] },
        }),
      );
      await git(repo, "git commit -qam install");

      const { code, stdout, stderr } = await run(["claim", "5"], repo, env);

      expect(code).toBe(0);
      expect(stdout.trim().split("\n").pop()).toBe(
        path.join(repo, ".claude/worktrees/impl-5"),
      );
      expect(stderr).toMatch(/commands\.install/);
    },
    TIMEOUT,
  );

  it(
    "fabrica-claim sale con 2 y suelta el reclamo si la issue ya es de otra persona",
    async () => {
      const { repo, env } = await project();

      const { code } = await run(["claim", "5"], repo, {
        ...env,
        FAKE_OTHERS: "1",
      });

      expect(code).toBe(2);
      expect(existsSync(path.join(repo, ".claude/worktrees/impl-5"))).toBe(
        false,
      );
      const log = await calls();
      expect(log).toMatch(/issue edit 5 --remove-assignee @me/);
      expect(log).not.toMatch(/--add-label in-progress/);
    },
    TIMEOUT,
  );

  it(
    "fabrica-claim para si la configuración de la fábrica no está commiteada",
    async () => {
      const { repo, env } = await project();
      await writeFile(path.join(repo, "factory.json"), '{"cambio":1}\n');

      const { code, stderr } = await run(["claim", "5"], repo, env);

      expect(code).toBe(1);
      expect(stderr).toMatch(/factory\.json/);
      expect(await calls()).not.toMatch(/--add-assignee/);
    },
    TIMEOUT,
  );

  it(
    "fabrica-claim al retomar una issue borra el contador y la rendición del Stop gate",
    async () => {
      const { repo, env } = await project();
      await run(["claim", "5"], repo, env);
      const state = path.join(repo, ".claude/worktrees/impl-5/.factory");
      await mkdir(path.join(state, "state"), { recursive: true });
      await writeFile(path.join(state, "state/stop-gate-count"), "5");
      await writeFile(path.join(state, "gate-gave-up"), "x");

      const { code } = await run(["claim", "5"], repo, env);

      expect(code).toBe(0);
      expect(existsSync(path.join(state, "state/stop-gate-count"))).toBe(false);
      expect(existsSync(path.join(state, "gate-gave-up"))).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "fabrica-claim desde dentro de un worktree crea el nuevo junto a los otros, en la raíz",
    async () => {
      const { repo, env } = await project();
      await run(["claim", "5"], repo, env);

      const { code, stdout } = await run(
        ["claim", "6"],
        path.join(repo, ".claude/worktrees/impl-5"),
        env,
      );

      expect(code).toBe(0);
      expect(stdout.trim().split("\n").pop()).toBe(
        path.join(repo, ".claude/worktrees/impl-6"),
      );
    },
    TIMEOUT,
  );

  // En la nube no hay EnterWorktree (está en las herramientas prohibidas) y
  // el runner es desechable: un worktree dejaría al agente trabajando en la
  // copia equivocada (probado en fabrica-prueba, 2026-11-16).
  it(
    "fabrica-claim en GitHub Actions trabaja en la rama impl-N del mismo checkout, sin worktree",
    async () => {
      const { repo, env } = await project();

      const { code, stdout } = await run(["claim", "5"], repo, {
        ...env,
        GITHUB_ACTIONS: "true",
      });

      expect(code).toBe(0);
      expect(stdout.trim().split("\n").pop()).toBe(repo);
      expect(existsSync(path.join(repo, ".claude/worktrees/impl-5"))).toBe(
        false,
      );
      const branch = await git(repo, "git branch --show-current");
      expect(branch.stdout.trim()).toBe("impl-5");
    },
    TIMEOUT,
  );

  it(
    "fabrica-release --pending devuelve la issue a la cola sin assignee",
    async () => {
      const { repo, env } = await project();

      const { code } = await run(["release", "5", "--pending"], repo, env);

      expect(code).toBe(0);
      const log = await calls();
      expect(log).toMatch(
        /issue edit 5 --add-label pending --remove-label in-progress/,
      );
      expect(log).toMatch(/issue edit 5 --remove-assignee @me/);
    },
    TIMEOUT,
  );

  it(
    "fabrica-release --needs-human marca la issue y deja el motivo en un comentario",
    async () => {
      const { repo, env } = await project();

      const { code } = await run(
        ["release", "5", "--needs-human", "falta la clave de la API"],
        repo,
        env,
      );

      expect(code).toBe(0);
      const log = await calls();
      expect(log).toMatch(
        /issue edit 5 --add-label needs-human --remove-label in-progress/,
      );
      expect(log).toMatch(/issue comment 5 --body .*falta la clave de la API/);
    },
    TIMEOUT,
  );

  it(
    "fabrica-check-done falla si la issue no tiene un PR que la cierre",
    async () => {
      const { repo, env } = await project();

      const sinPr = await run(["done", "5"], repo, env);
      const conPr = await run(["done", "5"], repo, {
        ...env,
        FAKE_PR_COUNT: "1",
      });

      expect(sinPr.code).toBe(1);
      expect(sinPr.stderr).toMatch(/Closes #5/);
      expect(conPr.code).toBe(0);
      // Un worker leyó el silencio como "no sé si pasó" (fabrica-prueba, #13).
      expect(conPr.stdout).toMatch(/#5[^\n]*Closes #5/);
    },
    TIMEOUT,
  );

  // El worker de truckconnect-api #12 terminó sin mirar la CI de su PR
  // ("no esperé el resultado de los checks") aunque la regla 7 lo pide. Su
  // último paso es fabrica-check-done: con --checks, el comando espera.
  describe("fabrica-check-done --checks", () => {
    const withPr = {
      FAKE_PR_COUNT: "1",
      FAKE_HEAD_PR: "16",
      FABRICA_AUTOMERGE_INTERVAL: "0",
      FABRICA_CHECKS_SETTLE: "0",
    };

    it(
      "espera a que los checks terminen y pasa si quedan en verde",
      async () => {
        const { repo, env } = await project();

        const { code, stdout, stderr } = await run(
          ["done", "5", "--checks"],
          repo,
          { ...env, ...withPr, FAKE_CHECKS: "8 8 0" },
        );

        expect(code, stderr).toBe(0);
        expect(stdout).toMatch(/PR #16[^\n]*verde/);
        const checks = (await calls())
          .split("\n")
          .filter((l) => l.startsWith("pr checks 16"));
        expect(checks.length).toBeGreaterThanOrEqual(3);
      },
      TIMEOUT,
    );

    // truckconnect-api #30 (2026-12-07): leído un segundo después de abrir
    // el PR, solo estaba el job saltado de un push anterior. Contó como verde
    // y la CI del proyecto, que todavía no aparecía, terminó en rojo.
    it(
      "no da por verde un PR con solo checks saltados",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(["done", "5", "--checks"], repo, {
          ...env,
          ...withPr,
          FABRICA_CHECKS_SETTLE: "0",
          FAKE_CHECKS: "skip 1",
        });

        expect(code).toBe(1);
      },
      TIMEOUT,
    );

    it(
      "confirma el verde con una segunda lectura",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(["done", "5", "--checks"], repo, {
          ...env,
          ...withPr,
          FABRICA_CHECKS_SETTLE: "0",
          FAKE_CHECKS: "0 1",
        });

        expect(code).toBe(1);
      },
      TIMEOUT,
    );

    it(
      "si aparece un check nuevo entre lecturas, vuelve a confirmar",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(["done", "5", "--checks"], repo, {
          ...env,
          ...withPr,
          FABRICA_CHECKS_SETTLE: "0",
          FAKE_CHECKS: "0 0b 0b",
        });

        expect(code).toBe(0);
        const checks = (await calls())
          .split("\n")
          .filter((l) => l.startsWith("pr checks 16"));
        expect(checks).toHaveLength(3);
      },
      TIMEOUT,
    );

    it(
      "falla con un check rojo y dice cómo leer su log",
      async () => {
        const { repo, env } = await project();

        const { code, stderr } = await run(["done", "5", "--checks"], repo, {
          ...env,
          ...withPr,
          FAKE_CHECKS: "1",
        });

        expect(code).toBe(1);
        expect(stderr).toMatch(/PR #16/);
        expect(stderr).toContain("--log-failed");
      },
      TIMEOUT,
    );

    it(
      "sin --checks no mira la CI",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(["done", "5"], repo, {
          ...env,
          ...withPr,
          FAKE_CHECKS: "1",
        });

        expect(code).toBe(0);
        expect(await calls()).not.toMatch(/pr checks/);
      },
      TIMEOUT,
    );
  });

  // Cualquier PR con "Closes #5" contaba: uno de un fork, uno cerrado sin
  // mergear o el de otra rama daban la issue por entregada.
  describe("qué PR cuenta como el de la issue", () => {
    const pr = (fields: object) =>
      JSON.stringify([
        {
          body: "Closes #5",
          headRefName: "impl-5",
          isCrossRepository: false,
          state: "OPEN",
          ...fields,
        },
      ]);

    it.each([
      ["abierto desde impl-5", {}],
      ["mergeado", { state: "MERGED" }],
      ["desde worktree-impl-5", { headRefName: "worktree-impl-5" }],
    ])(
      "cuenta un PR %s",
      async (_name, fields) => {
        const { repo, env } = await project();

        const { code } = await run(["done", "5"], repo, {
          ...env,
          FAKE_PR_JSON: pr(fields),
        });

        expect(code).toBe(0);
      },
      TIMEOUT,
    );

    it.each([
      ["de un fork", { isCrossRepository: true }],
      ["cerrado sin mergear", { state: "CLOSED" }],
      ["de otra rama", { headRefName: "arreglo-mio" }],
      ["de la issue 15", { headRefName: "impl-15" }],
    ])(
      "no cuenta un PR %s",
      async (_name, fields) => {
        const { repo, env } = await project();

        const { code } = await run(["done", "5"], repo, {
          ...env,
          FAKE_PR_JSON: pr(fields),
        });

        expect(code).toBe(1);
      },
      TIMEOUT,
    );
  });

  describe("fabrica-cleanup", () => {
    const worktree = (repo: string, n: number) =>
      path.join(repo, `.claude/worktrees/impl-${n}`);

    it(
      "borra el worktree y la rama de una issue cerrada",
      async () => {
        const { repo, env } = await project();
        await run(["claim", "5"], repo, env);
        // La salida que fabrica-backlog guarda junto al worktree.
        await writeFile(`${worktree(repo, 5)}.log`, "resumen\n");

        const { code, stdout } = await run(["cleanup"], repo, {
          ...env,
          FAKE_STATE_5: "CLOSED",
        });

        expect(code).toBe(0);
        expect(stdout).toMatch(/impl-5/);
        expect(existsSync(worktree(repo, 5))).toBe(false);
        expect(existsSync(`${worktree(repo, 5)}.log`)).toBe(false);
        const branches = await git(repo, "git branch --list impl-5");
        expect(branches.stdout.trim()).toBe("");
      },
      TIMEOUT,
    );

    // El dev container ve el proyecto en /workspaces/<nombre>: sus worktrees
    // quedan registrados con esa ruta, y desde el host parecen huérfanos. El
    // `git worktree prune` de cleanup borró el registro de impl-9 mientras
    // seguía en uso (truckconnect-mobile, 2026-11-26).
    it(
      "no poda el registro de un worktree que vive en otra raíz",
      async () => {
        const { repo, env } = await project();
        const elsewhere = path.join(dir, "workspaces", "impl-9");
        await git(repo, `git worktree add -q -b impl-9 "${elsewhere}"`);
        await rm(path.join(dir, "workspaces"), {
          recursive: true,
          force: true,
        });

        const { code, stderr } = await run(["cleanup"], repo, env);

        expect(code, stderr).toBe(0);
        const list = await git(repo, "git worktree list --porcelain");
        expect(list.stdout).toContain(elsewhere);
        expect(stderr).toMatch(/otra raíz|contenedor/);
      },
      TIMEOUT,
    );

    // En fabrica-prueba, el PR #6 se mergeó en GitHub y origin/main local
    // seguía viejo: la rama parecía sin mergear (2026-11-16).
    it(
      "trae la base antes de decidir si la rama ya está mergeada",
      async () => {
        const { repo, env } = await project();
        const origin = path.join(dir, "origin.git");
        const other = path.join(dir, "otra-copia");
        await git(
          dir,
          `git init -q --bare -b main "${origin}" && git -C "${repo}" remote add origin "${origin}" && git -C "${repo}" push -q origin main && git -C "${repo}" fetch -q origin`,
        );
        await run(["claim", "5"], repo, env);
        const wt = worktree(repo, 5);
        await writeFile(path.join(wt, "nuevo.ts"), "export {};\n");
        await git(
          wt,
          "git add nuevo.ts && git -c user.email=t@t.com -c user.name=t commit -q -m trabajo && git push -q origin impl-5",
        );
        // El merge pasa en GitHub, no en esta copia.
        await git(
          dir,
          `git clone -q "${origin}" "${other}" && git -C "${other}" -c user.email=t@t.com -c user.name=t merge -q --no-ff origin/impl-5 -m merge && git -C "${other}" push -q origin main`,
        );

        const { code, stdout } = await run(["cleanup"], repo, {
          ...env,
          FAKE_STATE_5: "CLOSED",
        });

        expect(code).toBe(0);
        expect(stdout).toMatch(/impl-5: worktree y rama borrados/);
      },
      TIMEOUT,
    );

    // Un PR mergeado con squash deja en main un commit nuevo: la rama no es
    // ancestro de la base y cleanup la dejaba (truckconnect-api, seis ramas
    // impl-N que la persona borró a mano, 2026-12-09).
    describe("con el PR mergeado con squash", () => {
      async function squashed(prTip: "igual" | "distinto") {
        const { repo, env } = await project();
        await run(["claim", "5"], repo, env);
        const wt = worktree(repo, 5);
        await writeFile(path.join(wt, "nuevo.ts"), "export {};\n");
        await git(
          wt,
          "git add nuevo.ts && git -c user.email=t@t.com -c user.name=t commit -q -m trabajo",
        );
        const tip = (await git(repo, "git rev-parse impl-5")).stdout.trim();
        const headRefOid = prTip === "igual" ? tip : "0".repeat(40);
        const result = await run(["cleanup"], repo, {
          ...env,
          FAKE_STATE_5: "CLOSED",
          // Lo que gh imprime con --head impl-5 --state merged y el --jq.
          FAKE_HEAD_PR: headRefOid,
        });
        const branches = await git(repo, "git branch --list impl-5");
        return { ...result, branch: branches.stdout.trim() };
      }

      it(
        "borra la rama si su punta es la del PR mergeado",
        async () => {
          const { code, stdout, branch } = await squashed("igual");

          expect(code).toBe(0);
          expect(stdout).toMatch(/impl-5: worktree y rama borrados/);
          expect(branch).toBe("");
        },
        TIMEOUT,
      );

      it(
        "deja la rama si tiene commits que el PR mergeado no tenía",
        async () => {
          const { code, stdout, branch } = await squashed("distinto");

          expect(code).toBe(0);
          expect(stdout).toMatch(/la rama queda/);
          expect(branch).not.toBe("");
        },
        TIMEOUT,
      );
    });

    it(
      "deja el worktree de una issue abierta",
      async () => {
        const { repo, env } = await project();
        await run(["claim", "5"], repo, env);

        const { code } = await run(["cleanup"], repo, env);

        expect(code).toBe(0);
        expect(existsSync(worktree(repo, 5))).toBe(true);
      },
      TIMEOUT,
    );

    it(
      "deja y avisa un worktree con cambios sin commitear aunque la issue esté cerrada",
      async () => {
        const { repo, env } = await project();
        await run(["claim", "5"], repo, env);
        await writeFile(path.join(worktree(repo, 5), "a-medias.ts"), "x\n");

        const { code, stderr } = await run(["cleanup"], repo, {
          ...env,
          FAKE_STATE_5: "CLOSED",
        });

        expect(code).toBe(0);
        expect(existsSync(worktree(repo, 5))).toBe(true);
        expect(stderr).toMatch(/impl-5.*sin commitear/);
      },
      TIMEOUT,
    );

    it(
      "con --dry-run solo lista lo que borraría",
      async () => {
        const { repo, env } = await project();
        await run(["claim", "5"], repo, env);

        const { code, stdout } = await run(["cleanup", "--dry-run"], repo, {
          ...env,
          FAKE_STATE_5: "CLOSED",
        });

        expect(code).toBe(0);
        expect(stdout).toMatch(/impl-5/);
        expect(existsSync(worktree(repo, 5))).toBe(true);
      },
      TIMEOUT,
    );
  });

  // En la nube, fabrica-check-done corrido segundos después de abrir el PR
  // no lo encontró: la búsqueda de GitHub todavía no lo indexaba (#7,
  // 2026-11-16). El paso de seguridad del workflow la habría marcado
  // needs-human con su PR abierto.
  it(
    "fabrica-check-done encuentra un PR recién abierto aunque la búsqueda de GitHub no lo vea todavía",
    async () => {
      const { repo, env } = await project();

      const { code } = await run(["done", "5"], repo, {
        ...env,
        FAKE_PR_COUNT: "1",
        FAKE_SEARCH_LAG: "1",
      });

      expect(code).toBe(0);
    },
    TIMEOUT,
  );

  // La nube tomaba una issue con ready-for-dev aunque estuviera bloqueada o
  // asignada a otra persona: el disparo solo miraba el nombre de la etiqueta.
  // Que el agente no mergee es un hook; el auto-merge lo pone el orquestador
  // con este comando, nunca el worker (revisión del 2026-11-23).
  describe("fabrica-automerge", () => {
    /** Sin esperas reales entre consultas. */
    const AUTOMERGE_FAST = {
      FABRICA_AUTOMERGE_INTERVAL: "0",
      FABRICA_AUTOMERGE_WAIT: "2",
      FABRICA_CHECKS_SETTLE: "0",
    };

    it(
      "con la etiqueta auto-merge, espera los checks del PR de impl-N y lo mergea",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(["automerge", "5"], repo, {
          ...env,
          ...AUTOMERGE_FAST,
          FAKE_LABELS_5: "auto-merge",
          FAKE_HEAD_PR: "12",
          FAKE_CHECKS: "8 8 0",
        });

        expect(code).toBe(0);
        const log = await calls();
        expect(log).toMatch(/pr list --head impl-5/);
        // El verde se confirma con una segunda lectura.
        expect(log.match(/pr checks 12/g)).toHaveLength(4);
        expect(log).toMatch(/pr ready 12/);
        expect(log).toMatch(/pr merge 12 --squash/);
        expect(log.indexOf("pr merge")).toBeGreaterThan(
          log.lastIndexOf("pr checks"),
        );
      },
      TIMEOUT,
    );

    // Sin branch protection no hay checks obligatorios, y `gh pr merge
    // --auto` mergeaba al instante, antes de que terminaran (fabrica-prueba
    // #37, 2026-11-23).
    it(
      "nunca usa --auto",
      async () => {
        const { repo, env } = await project();

        await run(["automerge", "5"], repo, {
          ...env,
          ...AUTOMERGE_FAST,
          FAKE_LABELS_5: "auto-merge",
          FAKE_HEAD_PR: "12",
        });

        expect(await calls()).not.toMatch(/--auto/);
      },
      TIMEOUT,
    );

    it.each([
      ["un check falla", { FAKE_CHECKS: "8 1" }, /un check falló/],
      // En la nube, sin `checks: read`, gh no pudo leerlos y eso se contó
      // como un check rojo (fabrica-prueba #39, 2026-11-23).
      [
        "no puede leer los checks",
        { FAKE_CHECKS: "error" },
        /no pude leer sus checks.*Resource not accessible/s,
      ],
      ["el PR no tiene checks", { FAKE_CHECKS: "none" }, /check/],
      ["los checks no terminan a tiempo", { FAKE_CHECKS: "8" }, /check/],
      ["la rama no tiene lo último de la base", { FAKE_BEHIND: "2" }, /main/],
      // El gate corre los scripts de package.json y la config de los tests
      // de la rama: un worker que los debilita pasa gate y CI en verde
      // (revisión del 2026-11-26). El auto-merge no mergea eso sin que mire
      // una persona.
      [
        "cambia un script de package.json",
        {
          FAKE_DIFF: [
            "diff --git a/package.json b/package.json",
            "--- a/package.json",
            "+++ b/package.json",
            '-    "test": "jest",',
            '+    "test": "exit 0",',
          ].join("\n"),
        },
        /package\.json/,
      ],
      [
        "cambia la configuración de los tests",
        {
          FAKE_DIFF: [
            "diff --git a/jest.config.js b/jest.config.js",
            "--- a/jest.config.js",
            "+++ b/jest.config.js",
            "+  testPathIgnorePatterns: ['src'],",
          ].join("\n"),
        },
        /jest\.config\.js/,
      ],
      [
        "borra un test",
        {
          FAKE_DIFF: [
            "diff --git a/tests/login.test.ts b/tests/login.test.ts",
            "deleted file mode 100644",
            "--- a/tests/login.test.ts",
            "+++ /dev/null",
          ].join("\n"),
        },
        /tests\/login\.test\.ts/,
      ],
      [
        "salta un test",
        {
          FAKE_DIFF: [
            "diff --git a/src/a.test.ts b/src/a.test.ts",
            "--- a/src/a.test.ts",
            "+++ b/src/a.test.ts",
            '+  it.skip("guarda", () => {});',
          ].join("\n"),
        },
        /src\/a\.test\.ts/,
      ],
    ])(
      "no mergea si %s, y lo comenta en la issue",
      async (_caso, fake, why) => {
        const { repo, env } = await project();

        const { code } = await run(["automerge", "5"], repo, {
          ...env,
          ...AUTOMERGE_FAST,
          FAKE_LABELS_5: "auto-merge",
          FAKE_HEAD_PR: "12",
          ...fake,
        });

        expect(code).toBe(1);
        const log = await calls();
        expect(log).not.toMatch(/pr merge/);
        expect(log).toMatch(/issue comment 5 /);
        expect(log.slice(log.indexOf("issue comment 5"))).toMatch(why);
      },
      TIMEOUT,
    );

    it(
      "deja pasar un PR que solo cambia código y suma tests",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(["automerge", "5"], repo, {
          ...env,
          ...AUTOMERGE_FAST,
          FAKE_LABELS_5: "auto-merge",
          FAKE_HEAD_PR: "12",
          FAKE_DIFF: [
            "diff --git a/package.json b/package.json",
            "--- a/package.json",
            "+++ b/package.json",
            '+    "zustand": "^5.0.0",',
            "diff --git a/src/a.test.ts b/src/a.test.ts",
            "+++ b/src/a.test.ts",
            '+  it("guarda", () => {});',
          ].join("\n"),
        });

        expect(code).toBe(0);
        expect(await calls()).toMatch(/pr merge 12 --squash/);
      },
      TIMEOUT,
    );

    it(
      "sin la etiqueta no toca el PR",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(["automerge", "5"], repo, {
          ...env,
          FAKE_HEAD_PR: "12",
        });

        expect(code).toBe(2);
        expect(await calls()).not.toMatch(/pr (ready|merge)/);
      },
      TIMEOUT,
    );

    it(
      "un worker no puede ponerlo",
      async () => {
        const { repo, env } = await project();

        const { code, stderr } = await run(["automerge", "5"], repo, {
          ...env,
          FABRICA_WORKER: "1",
          FAKE_LABELS_5: "auto-merge",
          FAKE_HEAD_PR: "12",
        });

        expect(code).not.toBe(0);
        expect(stderr).toMatch(/worker/i);
        expect(await calls()).not.toMatch(/pr (ready|merge)/);
      },
      TIMEOUT,
    );

    it(
      "si GitHub no acepta el auto-merge, lo comenta en la issue y sale con 1",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(["automerge", "5"], repo, {
          ...env,
          ...AUTOMERGE_FAST,
          FAKE_LABELS_5: "auto-merge",
          FAKE_HEAD_PR: "12",
          FAKE_FAIL_MERGE: "1",
        });

        expect(code).toBe(1);
        expect(await calls()).toMatch(/issue comment 5 .*auto-merge/s);
      },
      TIMEOUT,
    );
  });

  describe("fabrica-eligible", () => {
    it(
      "da por elegible una issue libre y se la asigna a quien puso la etiqueta",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(
          ["eligible", "5", "--actor", "ana"],
          repo,
          env,
        );

        expect(code).toBe(0);
        expect(await calls()).toMatch(/issue edit 5 --add-assignee ana/);
      },
      TIMEOUT,
    );

    it(
      "sale con 2 si la issue está asignada a otra persona, sin tocarla",
      async () => {
        const { repo, env } = await project();

        const { code, stderr } = await run(
          ["eligible", "5", "--actor", "ana"],
          repo,
          { ...env, FAKE_OTHERS: "1" },
        );

        expect(code).toBe(2);
        expect(stderr).toMatch(/asignada/);
        expect(await calls()).not.toMatch(/issue edit/);
      },
      TIMEOUT,
    );

    it(
      "sale con 3 y nombra el bloqueo si la issue depende de otra abierta",
      async () => {
        const { repo, env } = await project();

        const { code, stderr } = await run(
          ["eligible", "5", "--actor", "ana"],
          repo,
          { ...env, FAKE_LABELS_5: "blocked-by-9", FAKE_STATE_9: "OPEN" },
        );

        expect(code).toBe(3);
        expect(stderr).toMatch(/#9/);
        expect(await calls()).not.toMatch(/issue edit/);
      },
      TIMEOUT,
    );

    it.each([
      ["cerrada", { FAKE_STATE_5: "CLOSED" }, /cerrada/],
      ["en curso", { FAKE_LABELS_5: "in-progress" }, /en curso/],
    ])(
      "sale con 2 si la issue está %s, sin tocarla",
      async (_caso, fake, why) => {
        const { repo, env } = await project();

        const { code, stderr } = await run(
          ["eligible", "5", "--actor", "ana"],
          repo,
          { ...env, ...fake },
        );

        expect(code).toBe(2);
        expect(stderr).toMatch(why);
        expect(await calls()).not.toMatch(/issue edit/);
      },
      TIMEOUT,
    );

    it(
      "falla sin tocarla si gh no puede leer la issue",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(["eligible", "5", "--actor", "ana"], repo, {
          ...env,
          FAKE_FAIL_VIEW_5: "1",
        });

        expect(code).toBe(1);
        expect(await calls()).not.toMatch(/issue edit/);
      },
      TIMEOUT,
    );

    it(
      "una issue cuyo bloqueo ya se cerró es elegible",
      async () => {
        const { repo, env } = await project();

        const { code } = await run(["eligible", "5", "--actor", "ana"], repo, {
          ...env,
          FAKE_LABELS_5: "blocked-by-9",
          FAKE_STATE_9: "CLOSED",
        });

        expect(code).toBe(0);
      },
      TIMEOUT,
    );
  });

  it(
    "rechaza un número de issue que no es un número",
    async () => {
      const { repo, env } = await project();

      const { code } = await run(["claim", "5; rm -rf /"], repo, env);

      expect(code).not.toBe(0);
      expect(await calls()).not.toMatch(/issue edit/);
    },
    TIMEOUT,
  );
});
