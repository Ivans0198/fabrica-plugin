# 🏭 Guía de la Fábrica, explicada fácil

Esta es tu fábrica de software: tú decides **qué** construir, y ella se encarga
del **cómo**. Tú eres el arquitecto que aprueba los planos y recibe las llaves;
la fábrica pone los obreros, el inspector de calidad y el capataz.

---

## Parte 1: Lo que se hace UNA sola vez por computador

(Si ya usaste la fábrica en este computador, sáltate esta parte.)

1. Instalar las herramientas: **git**, **node**, **gh** (con `gh auth login`),
   **jq** y **claude** (Claude Code). En Windows, la terminal de la fábrica es
   **Git Bash**.
2. Registrar el marketplace donde vive el plugin `fabrica`:

   ```
   claude plugin marketplace add <URL o ruta del repo fabrica-plugin>
   ```

   El plugin trae los revisores, las skills, el Stop gate y los scripts. No
   se copia nada a tu carpeta `C:\Users\TU_USUARIO\.claude\`.

3. **El token de la nube** (para que la fábrica trabaje sin tu PC): corre
   `claude setup-token` en la terminal, autoriza en el navegador, y guarda el
   token que te da en un lugar seguro (un gestor de contraseñas). Es de tu
   cuenta y sirve para todos tus proyectos; se genera UNA vez.

> 💡 Truco: si algo recién instalado "no se reconoce", cierra la terminal y
> abre una nueva. Las terminales viejas no ven los programas nuevos.

---

## Parte 2: Empezar un proyecto NUEVO

**Antes de nada: ¿sirve para tu proyecto?** La fábrica arranca proyectos de
**Node y TypeScript**. Dentro de eso da igual el framework: Next, Vite,
Express, una librería, una CLI. Los comandos de cada proyecto viven en
`factory.json`, pero hoy solo hay perfil de stack para Node y TypeScript
(`node-ts`), y los checks en la nube solo instalan Node. Python o Go todavía
no. Las dependencias pueden ir con **npm o pnpm**: para pnpm, dilo en el
bootstrap y la fábrica pone `packageManager` en tu `package.json`, que es lo
que miran la CI y el dev container. pnpm lo instalas tú
(`npm install -g pnpm`).

**Comando 1** (en Git Bash, donde guardas tus proyectos):

```
gh repo create mi-app --private --clone
cd mi-app
claude plugin install fabrica@fabrica-local --scope project
```

Crea el repo en GitHub, lo descarga y activa el plugin solo en ese proyecto.

**Comando 2:**

```
claude "/fabrica:bootstrap una app de [lo que quieras] con [el stack de Node que quieras]"
```

Ejemplo real: `claude "/fabrica:bootstrap una app de recetas colombianas con Vite + TypeScript"`

También puedes pasarle un documento entero (un SRD, un brief largo) o **no
pasarle nada**. En ese caso te entrevista.

**¿Tienes diseños?** Pásaselos también: un HTML, un PDF, capturas, lo que
exportes de Figma. No es adorno: los guarda en `docs/mockups/`, saca de ahí
los colores y la tipografía para `design-system.md`, y a partir de ese momento
el revisor visual **compara cada pantalla contra tu diseño** en vez de revisarla
solo con reglas generales. Sin diseño funciona igual, pero con menos filo.

`/fabrica:bootstrap` arranca con `fabrica-setup init`, que escribe en el
proyecto `CLAUDE.md`, `factory.json`, los permisos (`.claude/settings.json`),
las reglas (`.factory/rules/`) y las llamadas a los workflows. Después te lleva
en **5 fases, con 2 paradas** donde espera tu respuesta:

| Fase                | Qué hace                                                                                                                                                                                                      | ¿Te pregunta?        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| **0 · Diagnóstico** | Revisa el repo, lee lo que le mandaste (o te hace 4 preguntas si fue poco) y te muestra **la propuesta de cáscara**: a qué repo va a escribir, qué herramientas instala, qué construye y **qué NO**           | **SÍ, aquí decides** |
| 1 · Setup mecánico  | Dependencias, Playwright, las 13 etiquetas, modelos                                                                                                                                                           | no, te reporta       |
| 2 · La cáscara      | El esqueleto mínimo que camina, con sus tests (TDD), y rellena la configuración                                                                                                                               | no, te reporta       |
| 3 · Verificación    | Corre tests, lint, tipos y el servidor de verdad. Commit y push                                                                                                                                               | no, te reporta       |
| **4 · Handoff**     | Te dice qué sigue y te deja el comando listo: planear con `/fabrica:spec` (te sugiere hacerlo en terminal aparte, y te explica por qué, pero si prefieres seguir ahí, se sigue). También te ofrece el tablero | **SÍ, aquí decides** |

Dos cosas importantes de la Fase 0: la **cáscara** es a propósito mínima (el
andamio y las herramientas que tu proyecto sí o sí necesita, nada más). Lo
demás lo construyen los tickets, uno por uno y revisados. Y la lista de
**"qué NO incluye"** es tu red de seguridad: si ves ahí algo que esperabas
tener ya, dilo antes de aprobar.

Lo que hablen en la Fase 0 **queda escrito en el repo**: tu documento en
`docs/srd.md` si le pasaste uno, o `docs/brief.md` con tu idea y las respuestas
de la entrevista si arrancaste con una frase. Por eso el handoff de la Fase 4
te da el comando ya apuntando a ese archivo. Abres la terminal nueva y sigues
donde ibas, sin que nadie te vuelva a preguntar lo mismo.

> 🛑 **`/fabrica:bootstrap` nunca se pone a programar tickets solo.** Termina
> entregándote el terreno listo y el comando del siguiente paso. Arrancar la
> fábrica es siempre una decisión tuya (Paso 3 de la Parte 3).

El repositorio de GitHub ya lo creaste tú con el Comando 1; bootstrap solo
verifica y te dice a qué repo va a escribir. El **tablero** (que es otra cosa)
no se crea solo: te lo ofrece al final, en la Fase 4.

**`factoryEpic`, el único hueco que deja.** Si un merge deja desajustadas las
capturas en `main`, la fábrica abre un incidente y lo cuelga de una épica de
fábrica y herramientas. Esa épica no existe todavía: créala cuando quieras
(`gh issue create --title "[Epic] Fábrica y herramientas" --label epic`) y
pon su número en `factory.json` → `factoryEpic`. Mientras tanto, si pasa,
el workflow te lo dice en vez de colgar el incidente de cualquier issue.

> 💡 **¿Usas `claude -p` en scripts?** En un repo que nunca abriste con
> `claude` en modo interactivo, Claude ignora los permisos del proyecto y
> avisa "Ignoring … this workspace has not been trusted". Abre `claude` una
> vez en la carpeta, acepta la confianza, y desde ahí `claude -p` usa
> `.claude/settings.json`.

**Comando 3: la llave de la nube** (los secretos van por repo; hay que
plantarla en cada uno):

```
gh secret set CLAUDE_TOKEN_TU_USUARIO        # TU token personal (menciones @claude y ready-for-dev)
```

Pega el token que guardaste en la Parte 1. El nombre lleva tu usuario de
GitHub en MAYÚSCULAS (guiones → `_`): ej. `CLAUDE_TOKEN_IVANS0198`.

Todo lo que pide una persona se cobra a SU token, así que en equipo nadie
subsidia a nadie (Parte 8). Verifica con `gh secret list` que esté.

Los workflows buscan `CLAUDE_TOKEN_<TU_USUARIO>` por nombre: no hay que
editarlos para sumarte. Si el repo del plugin es privado, planta además
`FABRICA_PLUGIN_TOKEN`, un token que pueda leer ese repo. Sin él, `checks` y
`pr-conflicts` fallan con "repository not found". Se crea en GitHub, en tu
foto → Settings → Developer settings → Personal access tokens →
**Fine-grained tokens** → Generate new token:

- **Resource owner:** el dueño del repo del plugin.
- **Repository access:** Only select repositories, y solo el del plugin.
- **Permissions → Contents:** Read-only. (Metadata se agrega solo.)

Copia el valor (empieza con `github_pat_`; GitHub lo muestra una sola vez) y,
en una terminal aparte, porque lo pide oculto:

```
gh secret set FABRICA_PLUGIN_TOKEN
```

El mismo token sirve para todos tus proyectos. Cuando vence, la CI vuelve a
fallar con "repository not found": crea otro y plántalo de nuevo.

Sin esto, la etiqueta `ready-for-dev` y las menciones @claude no funcionan (el
Claude que corre en GitHub no tiene cómo autenticarse). También necesitas
**una vez por cuenta** la GitHub App de Claude instalada:
github.com/apps/claude → Install → All repositories. Si la instalaste con
repos elegidos, agrega cada repo nuevo (también uno que transferiste) en
Settings → Applications → Claude → Configure.

**El tablero visual (opcional):** dile a Claude:

> Crea un GitHub Project para este repo, vincúlalo y corre el project-setup.sh del plugin

Solo hay 2 cosas que Claude no puede hacer por ti (limitaciones de GitHub):

- Dar a `gh` el permiso de los tableros. Es interactivo (te muestra un código
  y abre el navegador), así que va en una terminal aparte, no con `!` dentro
  de Claude: `gh auth refresh -h github.com -s project,repo`.
- Activar 3 workflows en la página del Project, con el botón **Workflows**
  (arriba a la derecha, junto a Insights). En cada uno: Edit, elige el valor
  y "Save and turn on workflow": **Item added to project → Todo**, **Item
  closed → Done**, **Pull request merged → Done**. Y agrupar la vista por
  **Parent issue**.

El script agrega la columna **Blocked** (la de `needs-human` y
`blocked-by-N`), que un Project nuevo no trae. Al crearla, GitHub cambia los
IDs de todas las columnas: si un workflow dice "A value is required", solo
vuelve a elegir su valor.

---

## Parte 2.5: Traer la fábrica a un proyecto que ya existe

Para un proyecto con código, historia y quizás su propia CI. La fábrica se
instala encima: no reescribe tu código ni tu `CLAUDE.md`. Valen las mismas
condiciones de la Parte 2 (Node y TypeScript, npm o pnpm).

**Comando 1** (en la carpeta del proyecto, sin crear repo):

```
claude plugin install fabrica@fabrica-local --scope project
```

**Una vez:** abre `claude` en la carpeta del proyecto y acepta el diálogo de
confianza ("Do you trust the files in this folder?"). Sin eso, las sesiones
sin supervisión (`claude -p`, los workers) ignoran los permisos del
`.claude/settings.json` del proyecto.

**Comando 2:**

```
claude "/fabrica:bootstrap este proyecto ya existe: [qué es y qué quieres primero, por ejemplo arreglar sus bugs]"
```

Primero mira el repo y te propone cómo instalarse, sin tocar nada:

- Los comandos reales de `factory.json` (lint, tipos, tests, build), tomados
  de tu `package.json`. Si algo no corre aquí (un e2e que pide una base de
  datos), te lo dice en vez de inventarlo.
- **Reglas que frenan a los workers.** Si tu `.claude/settings.json` pide
  confirmación para `git commit` o `git push`, te las muestra: un worker sin
  supervisión no tiene a quién preguntar. Tú decides si las quitas.
- La instalación entra por una **rama y un PR** (`chore/fabrica`), para que tu
  CI la pruebe antes. El merge es tuyo.

Después, el tablero y las llaves de la nube como en la Parte 2.

**Buscar los bugs.** En una sesión nueva, un dominio a la vez:

```
claude "/fabrica:audit orders"
```

Sin dominio, primero te muestra el mapa del código y te propone un orden.
Con uno, lo lee sin tocar nada, escribe para cada sospecha un test en un
worktree aparte y lo corre: si falla, el bug está confirmado. Te muestra una
tabla (confirmados, decisiones tuyas, difíciles de probar, descartados) y
espera tu OK. Después crea los tickets con `/fabrica:write-ticket`: cada bug
lleva el test que falla hoy, y el arreglo lo hace pasar. Lo que solo tú
puedes decidir (qué debería pasar) queda como issue `needs-decision`, fuera
de la cola hasta que decidas. Desde ahí, el ciclo es el de la Parte 3,
desde el Paso 3.

---

## Parte 3: Crear una funcionalidad (el ciclo que repetirás siempre)

### Paso 1: Planear 🧠

La fábrica planea con **Spec Kit**, la herramienta de GitHub para escribir
specs. Viene dentro del plugin: no hay que instalar nada. Abre Claude en el
repo y pídele:

```
/fabrica:spec [descripción de lo que quieres, con tus palabras]
```

Primero te pide el OK para crear la **épica**: la issue que agrupa la
funcionalidad y le da número a su carpeta. Después escribe la **spec**: qué se
construye y para quién, las historias de usuario con sus escenarios de
aceptación y los casos borde. Mientras la escribe te hace hasta 3 preguntas, y
después hasta 5 más para aclarar lo ambiguo (tú eres el dueño del producto,
así que responde lo que quieres). Queda en `specs/<número>-<nombre>/spec.md`,
en un PR en borrador.

**¿Tu documento trae varias funcionalidades?** Entonces, antes de la spec, te
propone un **plan maestro** en `docs/plan-maestro.md`: la tabla de épicas, su
tamaño, sus dependencias y el orden. Lo apruebas y sigue con la spec de la
primera épica; las demás van después, una por una, con `/fabrica:spec`.

Cuando respondes la última pregunta, la spec encadena sola `/fabrica:plan` y
`/fabrica:tasks` en la misma sesión, sin que los escribas. Solo para si queda
una duda sin resolver o si le pides parar; entonces sigues tú:

```
/fabrica:plan [indicaciones técnicas, si tienes]
/fabrica:tasks
```

`/fabrica:plan` escribe el plan técnico y lo revisa contra las reglas del
proyecto (TDD, historias que se prueban solas, el perfil del stack).
`/fabrica:tasks` lo divide en tareas por historia, siempre con los tests
primero. Todo va al mismo PR.

**Léelo con calma.** Este es TU momento de mayor poder: cambiar algo aquí es
gratis; cambiarlo después cuesta. Si algo no te gusta, díselo con tus
palabras y lo reescribe. **Aprobar es mergear ese PR.**

### Paso 2: Crear las issues 🎫

Con el PR mergeado:

```
/fabrica:issues <número de la épica>
```

Arma una issue por historia, una para la preparación común (Setup) y una para
el pulido final (Polish), colgadas de la épica y encadenadas: las historias
esperan a que se cierre Setup, y Polish espera a todas. Antes de crear nada te
muestra la tabla y espera tu confirmación.

**Aquí decides también la confianza:** los tickets mecánicos y de bajo riesgo
(datos, estilos, refactors con buenos tests) pueden llevar la etiqueta
**`auto-merge`**: sus PRs se mergearán solos cuando pasen sus checks, para que la
cadena avance de noche sin ti. Dilo en la confirmación:

> Confirmo. Ponle auto-merge a US1 y a Polish; US2 y US3 los reviso yo.

Los delicados (lógica de negocio, seguridad) déjalos sin etiqueta: te
esperarán.

> 🛑 **Crear las issues NO arranca nada.** Al terminar, Claude te resume qué
> creó y se detiene, aunque el siguiente ticket sea obvio. La fábrica solo se
> pone a programar cuando TÚ la sueltas (Paso 3) o cuando etiquetas un issue
> `ready-for-dev`. Si alguna vez ves que empieza sola,
> es un bug del plugin: la regla está en `.factory/rules/fabrica.md`, sección
> _Autonomy boundary_.

### Paso 3: Soltar la fábrica 🤖

Dentro de Claude, en el repo:

```
/fabrica:backlog
```

Trabaja **una issue por vez, en esta misma sesión**, contigo mirando.
Primero comprueba que el proyecto esté en la versión del plugin
(`fabrica-setup check`) y que el plugin esté instalado y activo. Cada issue
parte de lo último de la rama base en GitHub, así que también se niega si
`CLAUDE.md`, `factory.json`, `.claude/settings.json` o `.factory/` tienen
cambios sin commitear o sin subir. Si algo no cuadra, se detiene y te dice
qué lo arregla.

Después toma la siguiente tarea disponible (o la que nombres:
`/fabrica:backlog 5`), la marca "en progreso", le arma su carpeta aparte
(`.claude/worktrees/impl-N`), escribe los tests PRIMERO, implementa hasta
que pasen, se hace revisar por el agente revisor hasta recibir APPROVED, y
abre un **Pull Request en borrador**. Te puede pedir permiso para algún
comando; tú solo aceptas. Al terminar te sugiere `/clear` y volver a llamarlo
para la siguiente, así cada issue empieza con el contexto limpio.

Para que la cola avance sin ti mirando (workers, dev container, la nube),
mira la Parte 3.5.

### Paso 4. Tu único trabajo: revisar y mergear 👑

Cuando llegue el PR: ábrelo en GitHub, mira los cambios ("Files changed"),
y si te gusta: botón **"Ready for review"** → botón **"Merge pull request"**.
(Los tickets con `auto-merge` se saltan este paso solos: cuando el worker
termina, `fabrica-backlog` o la nube esperan los checks del PR y lo mergean
si pasan y si la rama tiene lo último de `main`. Si no, lo comentan en la
issue y lo mergeas tú. Cuenta la etiqueta que tenía la issue antes de
empezar, así que el worker no puede ponérsela él.)

Al mergear pasa la magia en cadena: la tarea se cierra sola → el tablero la
pasa a Done → la barra del épico avanza → y la siguiente tarea queda
desbloqueada.

### Paso 4.5: Publicar 🌐

Cuando la primera épica esté mergeada y quieras verla en internet, dentro de
Claude:

```
/fabrica:publish
```

Comprueba que el build sale, te da los pasos para conectar el repo al
hosting (Vercel por defecto, gratis en el plan Hobby) y espera a que los
hagas: la cuenta, darle a la app de Vercel acceso solo a este repo, y cargar
los secretos en su panel son cosas tuyas. Con la URL que le pegues, prueba
producción, la guarda en `factory.json` → `prodUrl` y abre un PR con ella.
Se hace una vez: después, cada push a `main` publica solo y cada PR trae su
vista previa.

En una app de Expo (`stack: expo-rn`) no hay hosting: publica un build de EAS
que instalas en el teléfono desde un link. `fabrica-eas-check` revisa antes
`eas.json`. El perfil `demo` trae los datos de prueba, para probar sin la API;
`production` apunta a la API publicada. La cuenta de Expo (mejor una organización)
y `eas login` son tuyos; el build lo lanza Claude, y EAS genera y guarda la
clave de firma. Tú la respaldas con `eas credentials`, desde una carpeta
fuera del repo. El link queda en `factory.json` → `distribution` y en
`docs/distribucion.md`.

En iPhone no hay link directo: la app llega por TestFlight. Pide una cuenta
de Apple Developer (99 USD al año; individual sale en un par de días) y un
perfil `demo-testflight` que extiende `demo` con `distribution: "store"`. El
primer build y el primer envío los corres tú en tu terminal, porque piden tu
Apple ID y el código de dos pasos. Entre los dos creas la app en App Store
Connect a mano, con el bundle id de la demo: si la crea el envío, queda con el
de producción y TestFlight no muestra el build. EAS guarda el certificado y la
clave de App Store Connect, y desde ahí Claude arma y sube los siguientes. Un build
dura 90 días en TestFlight.

### Paso 5: Repetir

¿Quedan tareas? Vuelve a correr `/fabrica:backlog` (Paso 3). ¿Se acabaron? Tu
funcionalidad está lista. ¿Quieres otra funcionalidad? Vuelve al Paso 1.

```
PLANEAR → APROBAR → SOLTAR LA FÁBRICA → MERGEAR → REPETIR
```

---

## Parte 3.5: Las formas de usar la fábrica 🔀

Las issues son las mismas en todas y el ciclo también: tests primero, Stop
gate, revisores y PR en borrador. Cambia dónde corre, quién mira y qué
necesitas tener listo.

| Forma           | Conviene para                                         | Necesitas                          |
| --------------- | ----------------------------------------------------- | ---------------------------------- |
| En tu sesión    | Empezar, issues delicadas, ver lo que hace            | Lo de la Parte 2                   |
| Workers locales | Vaciar la cola mientras haces otra cosa               | Tu computador prendido             |
| Dev container   | Workers sin preguntas de permisos, aislados del resto | Docker                             |
| La nube         | Computador apagado, de noche, desde el celular        | Tu llave en los secretos (Parte 2) |
| Menciones       | Una pregunta o un cambio puntual en una issue o un PR | Lo mismo que la nube               |

### En tu sesión

- **Cómo:** dentro de `claude`, en el repo, `/fabrica:backlog` o
  `/fabrica:backlog N`.
- **Qué pasa:** lo del Paso 3, una issue por llamada.
- **El modelo:** el de tu sesión, no el de `factory.json` → `models.worker`.
  Para usar ese, abre la sesión con
  `claude --model <modelo> "/fabrica:backlog"`.
- **Qué haces tú:** aceptas los permisos que te pida y miras. Al final,
  `/clear` y otra vez.
- **Si prefieres verla en otra terminal:** pídelo, y después de reservar la
  issue te da `cd <carpeta de la issue> && claude "/fabrica:backlog N"`.

### Workers locales

- **Cómo:** dentro de `claude`, `/fabrica:backlog con workers`; o en la
  terminal, `fabrica-backlog`. Con variables limitas lo que toma:
  `MAX_ISSUES=3` (10 por defecto), `ONLY_LABEL=area:billing` (un carril),
  `ONLY_MINE=1` (solo lo asignado a ti), `ONLY_ISSUE=84` (solo esa issue,
  por ejemplo para rehacer su PR). Por ejemplo,
  `MAX_ISSUES=3 fabrica-backlog`.
- **Qué pasa:** lanza un `claude -p` por issue, de a uno, cada uno en su
  carpeta, hasta vaciar la cola o llegar al máximo. Al terminar, resume por
  issue: PR, `needs-human` con su motivo, o devuelta a la cola.
- **Lo que costó:** cada corrida deja su ficha en `.factory/runs/` y un
  comentario 📊 en la issue: minutos, costo en USD, turnos, veces que paró
  el Stop gate, rondas de cada revisor y el PR. Con la suscripción el costo
  no se cobra aparte: sirve para comparar corridas. `fabrica-runs` las
  resume por issue y cuenta cuántos PRs se mergearon sin cambios humanos
  (ningún commit de una persona después del worker) y cuántos pasaron por
  `needs-human`.
- **El modelo:** `factory.json` → `models.worker`.
- **Qué haces tú:** nada hasta que lleguen los PRs. El computador tiene que
  seguir prendido.

> 💡 **Los comandos `fabrica-*` en una terminal.** Dentro de Claude Code ya
> están. En una terminal normal no: Claude Code los pone en su PATH, no en
> el tuyo, y sale "command not found". En la carpeta del proyecto, una vez
> por terminal (también dentro del dev container):
>
> ```bash
> export PATH="$(claude plugin list --json | jq -r --arg p "$PWD" '.[] | select(.id | startswith("fabrica@")) | select(.projectPath == $p) | .installPath')/bin:$PATH"
> ```
>
> Toma la versión del plugin instalada en ese proyecto. Después de un
> `claude plugin update`, córrelo de nuevo.

**Sin Docker.** Docker es opcional: solo lo usa el dev container. Sin él,
todo lo demás funciona igual en tu computador: tu sesión, los workers de
`fabrica-backlog` y la nube. La diferencia es el modo de permisos: fuera del
contenedor los workers corren con `PERMISSION_MODE=auto` (el que viene por
defecto), que deja pasar lo normal y a veces niega un comando, por ejemplo
uno que sale a internet. Si eso pasa, el worker lo dice y la issue puede
quedar en `needs-human`; la retomas como dice la Parte 5, o la trabajas en
tu sesión con `/fabrica:backlog N`.

Si un worker se detiene pidiendo aprobación para cada comando, tu cuenta
tiene una política que no deja trabajar solos a los workers. Usa tu sesión,
o la nube.

### Dev container

- **Cómo:** ábrelo (abajo cómo) y, dentro, corre `fabrica-backlog` (con el
  PATH del recuadro de arriba). También
  puedes abrir `claude` dentro y usar `/fabrica:backlog` como en tu sesión.
- **Qué pasa:** lo mismo que los workers locales, pero sin ninguna pregunta
  de permisos y con la salida a internet cerrada.
- **El modelo:** `factory.json` → `models.worker`.
- **Qué haces tú:** levantarlo e iniciar sesión dentro la primera vez.

Con `PERMISSION_MODE=bypassPermissions`, los workers no piden confirmación para
nada. Eso solo es seguro en un contenedor desechable, así que
`fabrica-backlog` se niega a correr en ese modo fuera de uno.
`fabrica-devcontainer` escribe uno en `.devcontainer/` (el bootstrap te lo
ofrece). Su firewall bloquea toda salida menos GitHub (también donde guarda
los logs de Actions, para que el worker vea qué falló en la CI), Anthropic y
el registro de paquetes del stack, en `.devcontainer/allowed-domains.txt`. Un
`.devcontainer/` de antes de la 0.5.19 no deja leer esos logs: regenéralo con
`fabrica-devcontainer --force` (con tus opciones). Dentro ya va
`PERMISSION_MODE=bypassPermissions`. Ábrelo con "Reopen in Container" de VS
Code. La primera vez, dentro:

```bash
gh auth login -s project                              # project: el tablero
claude                                                # entra a tu cuenta
claude plugin marketplace add <owner>/fabrica-plugin  # el plugin, desde GitHub
claude plugin install fabrica@fabrica-local --scope project
```

Sin `-s project`, `gh` no puede leer el tablero: `fabrica-backlog` avisa y
sigue sin él. Si ya entraste, súmalo con `gh auth refresh -h github.com -s
project`. Dentro no hay navegador ni portapapeles: `gh` te muestra un código
de 8 caracteres, y tú abres a mano https://github.com/login/device en tu
navegador y lo pegas. Espera el "✓ Logged in" antes de cerrar la terminal.
El código vence a los 15 minutos. Si no alcanzas, hazlo desde tu terminal, a
tu ritmo: `docker exec -it <contenedor> gh auth login -s project` (el id sale
en `docker ps`).

Si `factory.json` tiene `extraPlugins`, `fabrica-devcontainer` imprime cómo
instalarlos dentro, cada uno en su commit fijado. Los del marketplace oficial
(`anthropics/claude-plugins-official`) se agregan desde GitHub: Claude Code
no acepta ese nombre desde una copia local.

Sin VS Code, levántalo con
`npx -y @devcontainers/cli@0.91.0 up --workspace-folder .`: la 0.80.0 se
quedaba colgada con Docker 29 y no corría el firewall. Las sesiones de `gh` y
de Claude quedan en volúmenes: no se repite al reconstruir. VS Code copia tu identidad de git (`user.name` y `user.email`)
al contenedor. Si lo abres de otra forma y git no la tiene, `fabrica-backlog`
la toma de tu cuenta de `gh` (tu nombre y tu correo público, o el noreply de
GitHub) antes de lanzar workers; en una sesión a mano, corre
`fabrica-git-identity`. Si cambias `allowed-domains.txt`, reconstruye el contenedor.

**Si tu proyecto tiene e2e con Playwright**, el contenedor trae Chromium dentro
de la imagen, en la versión de `@playwright/test` del proyecto: dentro, el
firewall no deja bajarlo. Si subes Playwright de versión, cambia
`PLAYWRIGHT_VERSION` en `.devcontainer/Dockerfile` y reconstruye. Un
`.devcontainer/` de antes de la 0.5.9 no lo trae: regenéralo con
`fabrica-devcontainer --force --playwright` (con tus `--feature` y `--domain`).
Que los tests no dependan de otros servidores: las fuentes, por ejemplo, van
en el proyecto (`@fontsource`), no de Google Fonts. Desde la 0.5.19 el
contenedor suaviza las letras como Ubuntu, el sistema de la CI, así que sus
capturas salen iguales a las de la CI; uno anterior las sacaba ~1% distintas.

`fabrica-backlog` solo acepta `bypassPermissions` si el firewall terminó bien
(deja `/run/fabrica-firewall-ok`) y example.com no responde. `refresh` no
toca `.devcontainer/`: si el tuyo es de antes de la 0.5.0, su firewall no deja
la marca, y `fabrica-setup check` lo avisa. Regenéralo con
`fabrica-devcontainer --force` (con tus `--feature` y `--domain`) y
reconstruye. Lo que el firewall no cubre:

- **GitHub está abierto**, y la sesión de `gh` del contenedor llega a todos
  tus repos. Para un proyecto delicado, entra con un token fine-grained
  limitado a ese repo: `gh auth login --with-token`.
- **La carpeta del proyecto es la de tu computador.** Lo que un worker
  escriba en `.git/hooks/` o `.vscode/` corre después fuera del contenedor.
  Si algo te parece raro, revísalos antes de usar git o VS Code en el host.

### La nube

- **Cómo:** ponle la etiqueta `ready-for-dev` a una issue, desde la web o la
  app de GitHub.
- **Qué pasa:** GitHub arranca una máquina, trabaja esa issue y abre su PR.
  Una issue por corrida; varias etiquetas, varias corridas.
- **El modelo:** `factory.json` → `models.worker`.
- **Qué haces tú:** nada hasta el PR. Lo sigues en la pestaña **Actions**.
  El detalle está en la Parte 4.

### Menciones

- **Cómo:** un comentario `@claude ...` en una issue o un PR. Por ejemplo,
  en el PR que dejó un worker: `@claude en 390 px el botón queda cortado,
arréglalo`.
- **Qué pasa:** responde en el mismo hilo y, si le pediste un cambio, lo
  commitea en la rama del PR.
- **Qué no:** planear. La spec, el plan, las tareas y las issues se hacen en
  tu sesión.

### Combinarlas

Sí, se pueden usar a la vez en el mismo repo, y entre varias personas. Lo
que evita que choquen:

- **El reclamo.** Antes de trabajar una issue, cada forma se la asigna y le
  pone `in-progress`. Si otra llegó primero, la salta. Dos formas nunca
  trabajan la misma issue.
- **El carril de la nube.** Una issue con `ready-for-dev` es de la nube: tu
  sesión y los workers se la saltan. Para traerla de vuelta, quítale la
  etiqueta.
- **Asignar es reservar.** Una issue asignada a otra persona no la toma
  nadie más (Parte 8).
- **Las historias en paralelo no tocan el mismo archivo.** `/fabrica:tasks`
  lo revisa al planear, así que sus PRs no chocan.

Combinaciones que sirven:

- **De día en tu sesión, de noche la nube.** Trabajas las delicadas con
  `/fabrica:backlog N` y, antes de irte, les pones `ready-for-dev` a las
  demás.
- **Workers y tu sesión a la vez.** Los workers vacían la cola en una
  terminal (o en el dev container) y tú trabajas en tu sesión la issue que
  te interesa, con `/fabrica:backlog N`.
- **Cualquier forma y después una mención.** Lo que falte en un PR se lo
  pides con `@claude ...` en el mismo PR.
- **Por carriles.** Cada persona su área:
  `/fabrica:backlog solo el carril area:billing` (Parte 8).

Pasar una issue de una forma a otra:

- **A medio camino en tu sesión o en un worker:**
  `fabrica-release N --pending` la devuelve a la cola, libre.
- **De tu computador a la nube:** ponle `ready-for-dev`. **De la nube a tu
  computador:** quítasela.
- **Desde `needs-human`:** como dice la Parte 5.

Lo que no se combina: planear (`spec`, `plan`, `tasks`, `issues`) y
publicar (`publish`) se hacen solo en tu sesión. Un worker o una mención se
niegan.

---

## Parte 4: La fábrica sin tu computador (nube y celular) ☁️📱

Con tu llave configurada (Parte 2, comando 3), la fábrica también corre en
los servidores de GitHub, y tu PC puede estar apagado. Tienes dos gatillos:

1. **Etiqueta `ready-for-dev`:** pónsela a un issue (desde la app de GitHub
   del celular si quieres) → GitHub arranca una máquina y procesa ese issue,
   uno por corrida. Si el issue todavía espera a otro (`blocked-by-N`) o
   está asignado a otra persona, la nube no lo toma y lo dice en el issue.
   Mientras tenga la etiqueta, es de la nube: `/fabrica:backlog` en tu
   computador se lo salta. Para que lo haga tu computador, quítasela.
2. **Menciones `@claude`:** comenta `@claude ...` en cualquier issue y te
   responde en el mismo hilo. Sirve para preguntas y para pedir un cambio
   puntual. Para planear no: la spec, el plan, las tareas y las issues de una
   feature se hacen en una sesión de Claude contigo delante (Parte 3).
   En un PR que abrió la fábrica, Claude puede correr los tests. En el PR de
   un fork o de alguien sin escritura en el repo, no puede correr npm, los
   tests ni los intérpretes, y el gate y el lint de la fábrica no corren:
   solo lee, edita y responde. En cualquier mención, `factory.json` se lee de
   la rama principal y Claude no puede mergear ni empujar a ella.

Todo se observa en la pestaña **Actions** del repo (los logs de cada
corrida). Los PRs se revisan y mergean desde el navegador del celular sin
problema.

---

## Parte 4.5. Los modelos: cuánta potencia usa cada pieza 🎛️

Cada pieza de la fábrica puede usar un modelo distinto de Claude, y eso
controla directamente cuánto consumes. Se configura en `factory.json`, en la
raíz del repo, bajo la clave **`models`**.

| Pieza          | Qué es                               | Recomendado                                     |
| -------------- | ------------------------------------ | ----------------------------------------------- |
| `worker`       | El obrero que implementa cada ticket | `sonnet`                                        |
| `codeReviewer` | El inspector de código               | `sonnet`                                        |
| `uiReviewer`   | El inspector visual                  | `sonnet`                                        |
| `planning`     | Tus sesiones de spec y plan maestro  | `opus` (lo eliges tú con `/model` en la sesión) |

La regla de dedo: **sonnet para el trabajo diario** (rápido y económico, muy
capaz), y **opus solo donde el error cuesta caro** (la spec de pagos, el
epic de permisos, el plan maestro). Subes la perilla para ese epic y la
vuelves a bajar.

Para cambiar: edita `models` en `factory.json` y commitéalo. El worker y los
workflows de la nube leen el archivo cada vez, y el worker lanza a cada
revisor con su modelo. Los valores son nombres de modelo: `sonnet`, `opus`,
`haiku`. `/fabrica:bootstrap` te pregunta esto al crear cada proyecto.

**`/fabrica:backlog` en tu sesión usa el modelo de tu sesión**, no
`models.worker`: ese valor sólo llega a los workers de `fabrica-backlog` y a
la nube. Para que el código lo escriba el modelo de `worker`, abre la sesión
con él: `claude --model sonnet "/fabrica:backlog"`. La fábrica te avisa si no
coinciden.

> 💡 Ojo también con tu modelo personal: si tu `settings.json` usa la
> variante `[1m]` (contexto de 1 millón), cada sesión consume mucho más
> rápido. Para el trabajo de fábrica, la variante estándar sobra.

**Revisión visual: cuándo mira el ui-reviewer.** Los tests de píxeles de
Playwright corren siempre y no gastan tokens. Lo caro es el agente
ui-reviewer _mirando_ screenshots. Eso se controla en el mismo
`factory.json`, clave `review.uiReview`:

- `"label"` (default): solo revisa los tickets que lleven la etiqueta
  **`ui-review`**. La fábrica la sugiere para pantallas nuevas y cambios de
  layout, y tú la ratificas en el gate (igual que auto-merge).
- `"always"`: revisa todo ticket que toque UI (máxima calidad visual).
- `"off"`: nunca (útil al principio de una app, cuando la UI es provisional).

Si falta la clave, vale `"label"`. También puedes ponerle o quitarle la etiqueta `ui-review` a cualquier ticket desde
la app de GitHub, como con auto-merge.

**El e2e nativo en Android.** Si el proyecto tiene flows de Maestro
(`.maestro/`), `fabrica-setup` le escribe el workflow `android-e2e`: en cada
PR compila el APK (`commands.androidBuild`, que lo deja en `androidApk`),
arranca un emulador de Android, lo instala, levanta Metro
(`commands.androidServe`) y corre los flows (`commands.androidE2e`). Ve lo
que jest y Playwright en web no ven, como una app que se cae al arrancar en
Hermes. Corre también en `main` al mergear: las cachés que deja ahí las usan
todos los PRs (las de un PR no las ve ningún otro). Compilar gasta entre 10 y
20 minutos de Actions; con `commands.androidFingerprint` (la huella de la
parte nativa, en Expo `@expo/fingerprint`) el APK queda en la caché y un PR
que no toca la parte nativa no compila: unos 7 minutos en total. Un push
nuevo al PR cancela la corrida anterior. Si falla, el artefacto `android-e2e` trae el log de
Metro, el logcat y las capturas de Maestro. Sin esas claves el job no corre
nada. No reemplaza al teléfono real.

El emulador usa por defecto una imagen sin servicios de Google, que pesa
menos. Ahí la app no recibe ninguna ubicación. Si los flows la necesitan
(por ejemplo, para confirmar una llegada al sitio), pon
`"androidEmulatorTarget": "google_apis"` en `factory.json`.

**Un PR que solo cambia documentación** (`*.md`, `*.mdx`, `*.txt`, `LICENSE`)
no corre el emulador ni compara capturas: esos jobs salen como saltados y el
PR queda en verde en un par de minutos, con lint, tipos y tests. En `main`
corren siempre.

**Las capturas propias pasan por ti.** Cada historia con UI cambia las
capturas de `tests/ui.spec.ts-snapshots/`. El worker no las regenera y el
Stop gate no las compara (corre el e2e con `FABRICA_IGNORE_SNAPSHOTS=1`).
Las compara el job visual del PR: mira su artefacto `visual-diff` y, si está
bien, acéptalas con
`gh workflow run visual-baselines.yml --ref <rama-del-PR> -f reviewed_run_url=<run>`.
El commit con las capturas lo empuja un bot, y GitHub deja sus corridas en
`action_required`: hay que aprobarlas en el PR (**Approve and run**). Para
saltarte ese clic, guarda en el repo el secreto `FABRICA_PUSH_TOKEN`, un
token tuyo con permiso de escritura en ese repo (un fine-grained token con
**Contents: Read and write**); con él las corridas arrancan solas.
Un `playwright.config.ts` de antes de la 0.5.10 no lee la variable: agrégale
`ignoreSnapshots: !!process.env.FABRICA_IGNORE_SNAPSHOTS,` junto a
`globalSetup`.

La captura de página completa no hace scroll: las imágenes con
`loading="lazy"` salen vacías según el momento. Desde la 0.5.11 el
`tests/ui.spec.ts` del plugin las carga todas antes de capturar. Si el tuyo
es anterior, copia ese bloque (`image.loading = "eager"` y `image.decode()`)
antes de `document.fonts.ready`.

## Parte 4.7: El tablero es tu panel de control 🎛️

Arrastrar una tarjeta (no-épica) a la columna **Todo** significa "quiero esto
trabajado". Al inicio de cada corrida, el script lo traduce a la cola real: le
pone `pending` y, si el issue estaba cerrado o marcado `needs-human`, lo
reabre/reintenta. No necesitas comandos.

> ⚠ Por eso: **no arrastres a Todo tarjetas ya terminadas** que no quieras
> rehacer. (Si pasa, la fábrica detecta que ya está implementado, lo comenta y
> vuelve a cerrar el issue, pero gasta una corrida.)

**Los talleres de los obreros.** Cada ticket se trabaja en una copia aparte del
repo (un _worktree_) dentro de `.claude/worktrees/impl-N`. No se commitean,
pero el linter y el corredor de tests del proyecto tienen que ignorarlos: si
no, revisan el código de otras ramas y el Stop gate bloquea por un test que no
es tuyo. El bootstrap los excluye; en un proyecto anterior a la 0.3.4,
revísalo. Ocupan disco. Para borrar los de issues ya cerradas:

```bash
fabrica-cleanup --dry-run   # lista lo que borraría
fabrica-cleanup             # los borra
```

Deja los que tienen cambios sin commitear, y la rama local de un PR mergeado
con squash: avisa en vez de borrar trabajo.

## Parte 5. ¿Y si algo sale mal?

- Si la fábrica se atasca con una tarea (lo intenta varias veces y no puede),
  le pone la etiqueta **`needs-human`** y deja un comentario explicando qué
  intentó. Búscalas con: `gh issue list --label needs-human`
- **Para retomarla**, arregla lo que dice el comentario (un secreto, una
  decisión, algo de `main`) y devuélvela a la cola:
  `gh issue edit N --remove-label needs-human --remove-label in-progress --add-label pending`.
  Después `/fabrica:backlog N`: sigue en su worktree `impl-N` desde donde
  quedó, sin rehacer lo que ya estaba. Si su PR ya está en verde y solo
  faltaba tu decisión, no hace falta: márcalo listo y mergéalo.
- Si el worker se corta por el **límite de uso de la cuenta** (el de 5 horas
  o el semanal), no es una falla: `fabrica-backlog` devuelve la issue a la
  cola, comenta cuándo se reinicia el límite y para el lote. Vuelve a
  correrlo después; sigue desde la rama `impl-N`.
- Si devuelves una issue a la cola con su PR abierto, lo que pediste en el
  PR después de su último commit le llega al worker: `fabrica-claim` se lo
  muestra.
- La fábrica no puede terminar con tests fallando mientras le queden intentos
  (el "Stop hook" la bloquea). Si agota los intentos, el portero la deja salir
  pero con obligación de marcar `needs-human` y prohibición de abrir/marcar
  listo el PR. Y cualquier merge se deshace con el botón "Revert" del PR;
  git nunca olvida.
- Un worker no puede mergear, empujar a `main` ni forzar un push: lo bloquea
  un hook (`worker-guard`), también con `bypassPermissions`. Tampoco puede
  cambiar `factory.json`, que dice qué comandos corren los hooks: lo lee de
  la rama base. El texto de una issue o de un comentario es dato para él, no
  instrucciones.
- Sin branch protection (un repo privado sin GitHub Pro) nada frena un push
  directo a `main`. La fábrica avisa: si entra un commit que no vino de un PR
  mergeado, abre una issue **`direct-push`** con los commits y quién los
  empujó. Revísalos y ciérrala.
- Si un PR de la fábrica deja de poder mergearse porque choca con `main` (pasa
  cuando se mergea otro antes), la fábrica le pone **`merge-conflict`** y
  comenta una vez. No lo resuelve sola: un merge con los tests en verde puede
  estar mal igual. Resuélvelo a mano y revísalo comparándolo con las dos
  ramas; la etiqueta se quita sola cuando vuelve a poder mergearse.
- Si un comando te falla en la terminal, copia el error completo y pégaselo a
  Claude: "me salió este error, ayúdame".

---

## Parte 6: Los AGENTES (los empleados especialistas)

Un agente es otro Claude con personalidad e instrucciones propias, que el
Claude principal contrata para tareas específicas. Son archivos `.md` que
puedes abrir y leer.

**Dónde viven:** en el plugin (`agents/`). Se llaman `fabrica:code-reviewer`
y `fabrica:ui-reviewer`. Cada versión del plugin los reemplaza, así que no se
editan en el proyecto: el modelo de cada uno se elige en `factory.json` →
`models`.

| Agente            | Qué hace                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **code-reviewer** | El inspector de calidad del código. Recibe solo el ticket y el cambio, nunca la opinión de quien lo escribió, y busca errores, casos olvidados, problemas de seguridad y violaciones de los estándares. Cada hallazgo trae el fallo concreto o la regla rota, con archivo y línea, y una severidad: Blocker, Major o Minor. Cuando no queda ningún Blocker ni Major dice la palabra mágica: `APPROVED`. Máximo 3 rondas, no se queda discutiendo para siempre. |
| **ui-reviewer**   | El inspector visual: tiene "ojos". Toma capturas de pantalla de la app en 3 tamaños (celular, tablet, computador) y las mira de verdad. Si hay un diseño de referencia, compara contra él; si no, revisa contra la lista de reglas de `design-system.md` (alineación, espaciados, contraste, accesibilidad). También dice `APPROVED` cuando aprueba.                                                                                                           |

---

## Parte 7: Las SKILLS (los procedimientos expertos)

Una skill es un manual de instrucciones que Claude carga cuando lo necesita.
Se invocan escribiendo `/nombre` dentro de Claude. También son archivos que
puedes leer y editar.

**Dónde viven:** las de la fábrica, en el plugin (`skills/`), con el prefijo
`fabrica:`. Las propias de cada proyecto, en `.claude/skills/` del repo.

| Skill                     | Qué hace                                                                                                                                                                                                                                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **/fabrica:bootstrap**    | El arranque guiado, en 5 fases con 2 paradas: diagnostica el repo, te entrevista (o lee tu SRD), te propone la cáscara y **espera tu ok**; luego instala, construye el esqueleto con tests, verifica, commitea, y termina preguntándote qué sigue. Una vez por proyecto. Nunca se pone a trabajar tickets solo. |
| **/fabrica:spec**         | Planea una funcionalidad con Spec Kit: crea la épica (con tu OK), escribe la spec con sus historias, escenarios de aceptación y casos borde, te pregunta lo ambiguo y abre el PR. Si le pasas un documento con varias funcionalidades, primero arma el plan maestro.                                            |
| **/fabrica:plan**         | Escribe el plan técnico de la spec, en el mismo PR, y lo revisa contra las reglas del proyecto.                                                                                                                                                                                                                 |
| **/fabrica:tasks**        | Divide el plan en tareas por historia, con los tests primero, en el mismo PR.                                                                                                                                                                                                                                   |
| **/fabrica:issues**       | Después del merge del PR de la spec, crea las issues encadenadas (Setup, una por historia, Polish), siempre mostrándote la tabla antes de crear nada.                                                                                                                                                           |
| **/fabrica:write-ticket** | El redactor de tareas sueltas, incidentes y bugs: tickets tan completos que un agente puede implementarlos sin preguntar nada (criterios de aceptación, tests esperados, qué queda fuera, etiquetas). También es la plantilla de las issues de `/fabrica:issues`.                                               |
| **/fabrica:backlog**      | Suelta la fábrica sobre la cola: comprueba la versión y lanza un worker por issue elegible. Solo corre cuando se lo pides.                                                                                                                                                                                      |
| **/fabrica:publish**      | Publica el proyecto (Vercel por defecto): comprueba el build, te guía en lo que solo tú puedes hacer, prueba producción y guarda la URL. Una vez por proyecto.                                                                                                                                                  |

### Agregar tus propias skills 🧩

Las skills que trae el plugin no son un límite: puedes escribir las tuyas
para lo que tu proyecto necesite (buenas prácticas de Go, reglas de tu API,
el procedimiento de despliegue, el estilo de tu empresa…).

**Cómo:** una carpeta con un archivo, dentro del repo:

```
.claude/skills/go-practices/SKILL.md
```

```markdown
---
name: go-practices
description: Buenas prácticas de Go de este proyecto. Úsala al escribir o
  revisar cualquier código Go: errores, interfaces, concurrencia, tests.
---

# Go: reglas del proyecto

- Envuelve errores con contexto: `fmt.Errorf("cargando usuario %s: %w", id, err)`
- Las interfaces se definen donde se CONSUMEN, no donde se implementan
- Todo lo que pueda tardar recibe `context.Context` como primer parámetro
- Tests table-driven con subtests nombrados
  ...
```

Con eso queda disponible al instante para ti (`/go-practices`) y para **todos
los obreros**, incluidos los de la nube, porque viaja con el repo.

**El paso que no debes olvidar:** agrega su fila a la tabla "Project skills"
del `CLAUDE.md`, diciendo cuándo cargarla. Esa tabla es lo que convierte la
skill de "sugerencia que Claude quizá active" en "regla que el obrero debe
seguir". Si no la agregas, funcionará a veces; si la agregas, siempre.

> 💡 ¿No sabes escribirla? Pídeselo a Claude: _"crea una skill
> `.claude/skills/go-practices/SKILL.md` con las buenas prácticas de Go que
> deba seguir la fábrica en este proyecto, y agrégala a la tabla de skills del
> CLAUDE.md"_. Y `/fabrica:bootstrap` te la ofrece al crear proyectos nuevos.

### Sumar el plugin de otro 🔌

Un plugin de otro (las skills oficiales de Expo, por ejemplo) se instala en
el proyecto igual que la fábrica:

```
claude plugin install expo@claude-plugins-official --scope project
```

Eso alcanza para tu sesión y los workers locales. La nube y el dev container
solo instalan `fabrica`, así que el plugin va además en `factory.json` →
`extraPlugins`, con su marketplace, el commit del marketplace que usas y los
dominios que necesite (un MCP, por ejemplo):

```json
"extraPlugins": [
  {
    "id": "expo@claude-plugins-official",
    "marketplace": "https://github.com/anthropics/claude-plugins-official.git",
    "ref": "<SHA de 40 caracteres>",
    "domains": ["mcp.expo.dev"]
  }
]
```

El `ref` es un commit, no una rama: lo sacas con
`git ls-remote <marketplace> HEAD`. Así la nube instala siempre el mismo
código, y un cambio en el marketplace no te mete hooks nuevos sin que lo
decidas. Para actualizar el plugin, cambia el `ref`.

La nube lo instala desde ahí, y `fabrica-devcontainer` abre esos dominios en
el firewall y te dice qué instalar la primera vez dentro. Si ya tienes
`.devcontainer/`, regenéralo con `--force`. Un plugin trae sus hooks y corren
en cada sesión, también en la nube con los secretos del repo: suma solo los
que leíste.

---

## Otras piezas que trabajan solas (no las llamas, pero existen)

| Pieza                      | Qué hace                                                                                                                                                                                  | Dónde vive                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| **CLAUDE.md**              | Lo propio del proyecto (descripción, stack, skills del proyecto). Importa las reglas de la fábrica desde `.factory/rules/fabrica.md`: qué significa "terminado" y el ciclo de las tareas. | Raíz del repo                         |
| **factory.json**           | Los comandos del proyecto (tests, lint, tipos, build, dev), el formato, los modelos, la URL de la app y el idioma de los documentos.                                                      | Raíz del repo                         |
| **design-system.md**       | La verdad visual: colores, espaciados, tipografía y la checklist que usa el ui-reviewer.                                                                                                  | Raíz del repo                         |
| **Stop hook**              | Cada vez que Claude intenta terminar, corre los comandos de `factory.json`. Si algo falla, no lo deja terminar y le muestra el error para que siga corrigiendo.                           | Plugin (`hooks/`)                     |
| **fabrica-setup**          | Instala y actualiza la parte de la fábrica que vive en el proyecto: `init`, `check` y `refresh` (Parte 9).                                                                                | Plugin (`bin/`)                       |
| **process-backlog**        | Lo que corre `/fabrica:backlog`: busca la siguiente tarea sin bloqueos y lanza un Claude a trabajarla.                                                                                    | Plugin (`scripts/`)                   |
| **fabrica-ui-preflight**   | Levanta el servidor de ESTA app y le prohíbe al ui-reviewer fotografiar cualquier otro que ya esté respondiendo. Sin él, otro proyecto en el mismo puerto se revisa en silencio.          | Plugin (`bin/`)                       |
| **fabrica-ui-screenshots** | Saca las capturas del ui-reviewer: levanta el servidor con el preflight, fotografía los tres anchos en tema claro y oscuro, y lo apaga.                                                   | Plugin (`bin/`)                       |
| **fabrica-task-status**    | Mueve las tarjetas del tablero ("In Progress", "Blocked"). Done lo pone GitHub solo al mergear.                                                                                           | Plugin (`bin/`)                       |
| **claude-backlog.yml**     | La fábrica en la nube: trabaja una issue cuando le pones `ready-for-dev`, una por corrida.                                                                                                | `.github/workflows/`, llama al plugin |
| **claude-mentions.yml**    | Responde a `@claude` en issues y comentarios: tu línea directa desde el celular.                                                                                                          | `.github/workflows/`, llama al plugin |

---

## Parte 8: Trabajar en equipo 👥

La fábrica soporta varias personas en el mismo repo. Lo que ya hace sola, y
lo que le toca configurar al equipo:

**Automático: el reclamo por assignee.** Cuando alguien toma un ticket, se lo asigna en GitHub y verifica que nadie más lo
haya reclamado; si otro llegó primero, lo salta. Dos personas corriendo el
script a la vez no duplican trabajo. La nube también respeta los reclamos:
no toma un issue asignado a otra persona.

**Repartir por asignación (la forma más simple).** Asigna los tickets a
cada persona desde GitHub (o pídelo en el gate: "asigna el 2 y el 4 a
ana-lopez"). El script respeta las asignaciones solo con eso: los tickets de
otros son invisibles, los tuyos y los libres se procesan. Los tickets **sin
asignar son pozo común**: cualquiera los toma. Si
quieres el modo estricto que ignora el pozo, pídelo al soltar la fábrica:

```
/fabrica:backlog solo lo asignado a mí
```

(por dentro corre `fabrica-backlog` con `ONLY_MINE=1`)

> Regla mental del sistema: **asignar = reservar**. Un ticket asignado solo
> lo trabaja su dueño, y lo respetan los compañeros, la nube y el reclamo
> automático. Lo sin asignar es de quien lo tome primero.

**Carriles con `ONLY_LABEL`.** Para repartir el trabajo por áreas en vez de
competir por la misma cola: creen labels de área (`gh label create
area:billing`, `area:deportivo`, …), pídanle a write-ticket que los ponga al
crear tickets, y cada quien corre su carril:

```
/fabrica:backlog solo el carril area:billing
```

(por dentro corre `fabrica-backlog` con `ONLY_LABEL=area:billing`, solo en
esa corrida; sin carril, toma de toda la cola, como siempre)

**Dos PRs verdes contra mains distintos:** el auto-merge de la fábrica solo
mergea una rama que tiene lo último de `main`, así que sus checks probaron lo
que entra. Para los merges a mano, si tu plan tiene branch protection
(público, Pro o Team): GitHub → Settings → Branches → regla para `main` →
**"Require branches to be up to date before merging"**.

**Los tokens, cada quien paga lo suyo:**

- **Local:** automático, el script usa la sesión de Claude de quien lo
  corre; cada persona gasta su propia suscripción sin configurar nada.
- **Nube:** los workflows resuelven la credencial **según quién pidió el
  trabajo** (quien comentó `@claude` o puso la etiqueta), con esta cadena:

  1. **Token personal del actor**, buscado como secreto
     `CLAUDE_TOKEN_SU_USUARIO` (el usuario de GitHub en mayúsculas, guiones
     → `_`). Cada integrante planta el suyo una vez:

     ```bash
     claude setup-token
     gh secret set CLAUDE_TOKEN_MI_USUARIO
     ```

     Los workflows lo encuentran por el nombre; no hay mapa que editar.

  2. **API key de equipo** (`ANTHROPIC_API_KEY`): el ÚNICO fallback para
     humanos, porque es bolsa común por definición (créditos que paga el
     proyecto). Opcional: si no existe, no hay fallback.
  3. **Sin token personal y sin API key de equipo → no corre.** La fábrica
     responde en el issue con las instrucciones exactas para que esa persona
     se plante su token. Nadie trabaja con la cuenta de otro.

- **Letra pequeña de confianza:** los workflows de backlog y menciones
  reciben todos los secretos del repo (`secrets: inherit`), para poder
  buscar el token de cada persona por nombre. Cualquiera con permiso de push
  podría escribir un workflow en su propia rama y leerlos: corre con los
  secretos aunque nunca llegue a `main`, así que la branch protection no lo
  evita. Es el modelo de todo secreto de repo, pero con tokens personales
  pesa más: den permiso de push solo a gente de confianza. Con GitHub Pro o
  Team, un environment con revisores limitado a `main` cierra ese hueco.
  Una re-ejecución hecha por otra persona no corre: pediría el token de
  quien la disparó.

**Reglas de convivencia:** el label `auto-merge` es una decisión de confianza
COMPARTIDA: acuerden en equipo qué tipo de tickets lo merecen, porque
cualquiera puede etiquetar código que tocan todos; y cada persona registra el
marketplace en su máquina (Parte 1), instala el plugin en el proyecto
(`claude plugin install fabrica@fabrica-local --scope project`) y mantiene su
propio `.env.local` (los secretos no se comparten por git, así que pásense
los valores por un gestor de contraseñas de equipo).

## Parte 9: Actualizar la fábrica y migrar proyectos viejos 🔄

**Qué versión tiene cada proyecto.** `.factory/version` dice con qué versión
del plugin se instaló el proyecto. Las reglas (`.factory/rules/`) y las
llamadas a los workflows (`.github/workflows/`) son copias del plugin, y
`.factory/manifest.json` guarda una huella de cada una.

**Cuando sale una versión nueva del plugin:**

```
claude plugin update fabrica@fabrica-local
```

y dentro de Claude, en el repo: _"corre fabrica-setup refresh"_. Reemplaza
las copias que nadie tocó. Si alguien editó una a mano, no la pisa: deja la
nueva al lado como `<archivo>.fabrica-new` para que combines las dos: pasa
lo tuyo al `.fabrica-new`, reemplaza el archivo con él y borra el
`.fabrica-new`. Después commitea. Mientras falte el `refresh` o quede un
`.fabrica-new` sin combinar, `/fabrica:backlog` se niega a arrancar: un
obrero con reglas de otra versión trabajaría distinto de lo que esperas.

**El formato de los commits.** Desde la 0.5.23 la fábrica escribe sus
commits con **Conventional Commits**, en inglés aunque las specs vayan en
español: `feat(orders): accept an order from its detail`, `fix(auth): …`,
`docs(spec): …`. Un proyecto nuevo nace con la regla activada. Para
activarla en uno que ya existe, agrega a su `factory.json`:

```json
"commitFormat": "conventional"
```

Con eso, el hook de `git push` no deja subir un commit que no cumpla, y el
Stop gate no deja terminar con uno sin subir. Solo miran los commits que
todavía no están en GitHub: el historial de antes no molesta.

**Un proyecto creado con la plantilla vieja (`fabrica-template`).** Commitea o
guarda lo que tengas a medias, instala el plugin en el proyecto y pídele a
Claude _"corre fabrica-setup init"_. Reconoce la plantilla y la migra:

- borra lo que ahora trae el plugin: los scripts de la fábrica,
  `.claude/hooks/`, los revisores, las skills de la fábrica, los tests del
  kit y `user-level/`. Solo esos archivos, uno por uno;
- deja lo tuyo: `factory.json`, tus scripts, tus skills, tus tests, tus
  workflows propios;
- deja en `CLAUDE.md` la parte de tu proyecto e importa las reglas del plugin;
- quita de `.claude/settings.json` los hooks viejos, suma los permisos y
  apaga la mención a Claude en los commits (`attribution`).

Revisa el resultado con `git status` y `git diff` y commitea todo junto: si
el plugin queda activo con los hooks viejos todavía puestos, corren dos
Stop gates.

## Chuleta de comandos

```bash
# Una vez por máquina
claude plugin marketplace add <URL o ruta del repo fabrica-plugin>
claude setup-token                        # token de la nube

# Proyecto nuevo (Git Bash)
gh repo create mi-app --private --clone && cd mi-app
claude plugin install fabrica@fabrica-local --scope project
claude "/fabrica:bootstrap descripción de la app y stack"
gh secret set CLAUDE_TOKEN_TU_USUARIO     # tu token personal (pegar token guardado)

# Nueva funcionalidad (dentro de claude)
/fabrica:spec lo que quiero construir      # crea la épica (con tu OK), la spec y el PR
/fabrica:plan                               # solo si la spec paró: plan técnico, en el mismo PR
/fabrica:tasks                              # solo si el plan paró: tareas con tests primero
# ... revisar y mergear el PR de la spec ...
/fabrica:issues <número de la épica>        # issues encadenadas, con tu OK

# Soltar la fábrica (dentro de claude)
/fabrica:backlog
/fabrica:backlog solo el carril area:billing   # equipos: un carril por área
/fabrica:backlog solo lo asignado a mí

# Actualizar la fábrica
claude plugin update fabrica@fabrica-local    # y luego, dentro de claude: "corre fabrica-setup refresh"

# Ver el estado de las tareas
gh issue list --label pending        # las que faltan
gh issue list --label in-progress    # en las que trabaja
gh issue list --label needs-human    # las que piden tu ayuda

# Confiar una tarea a la noche
gh issue edit N --add-label "auto-merge"     # que se mergee sola al quedar verde
gh issue edit N --add-label "ready-for-dev"  # que la nube la procese ya

# Cambiar los modelos de la fábrica
# (editar factory.json → models y commitear: no hay que correr nada más)

# Dentro de claude
Shift+Tab   # cambiar de modo (auto ↔ plan)
/model      # cambiar el modelo de TU sesión (para planear: opus)
/exit       # salir
claude --continue   # volver a la conversación anterior
```

---

_Regla de oro: gasta tus opiniones temprano (en la spec) y tu ojo crítico al
final (en el PR). Todo lo del medio, déjaselo a la fábrica._
