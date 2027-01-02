---
name: publish
description: Publica el proyecto y lo deja verificado. Una web va a un hosting (Vercel por defecto), con la URL en factory.json → prodUrl; una app de Expo sale como un build de EAS que se instala en el teléfono, con el link en factory.json → distribution. Guía a la persona en lo que solo ella puede hacer (las cuentas, los permisos, las claves). Solo en una sesión con una persona, y solo cuando lo pide.
argument-hint: "[vercel | netlify | cloudflare | demo | production]"
disable-model-invocation: true
---

# Publicar el proyecto

Publicar es una decisión de la persona y pasa por cuentas suyas, así que esto
se hace en una sesión interactiva. Si te llegó por un worker headless o por
una mención `@claude`, responde que publicar se hace en una sesión con la
persona y para.

No es una épica ni una issue: no hay código que un worker escriba. Se corre
cuando hay algo que mostrar (lo normal, después de mergear la primera épica)
y una sola vez por proyecto. Lo que venga después lo publica el hosting solo,
con cada push a la rama base.

## Lo que no haces

- Nunca creas la cuenta del hosting, ni aceptas sus términos, ni autorizas su
  app en GitHub: lo hace la persona en su navegador.
- Nunca pides ni escribes secretos en el chat. Si el proyecto necesita
  variables de entorno con secretos, la persona las carga en el panel del
  hosting; tú solo le dices cuáles.
- Nunca haces push a la rama base ni mergeas sin su OK.

## Pasos

1. **Chequeo.** `fabrica-setup check`. Si falla, muestra su mensaje y para.
   Si `factory.json` → `stack` es `expo-rn`, el proyecto es una app de Expo:
   sigue la sección **App de Expo (EAS)** de abajo en lugar de los pasos 2
   a 7.
2. **El build.** `fabrica-cmd build`. Si falla, para: no se publica algo que
   no compila. Anota dónde deja el resultado (Vite: `dist/`; Next.js: lo
   maneja el hosting) y qué variables de entorno lee el código
   (`import.meta.env`, `process.env`): las que sean secretos van al panel del
   hosting, nunca al repo.
3. **El hosting.** El que diga el argumento, o el que diga
   `docs/plan-maestro.md`, `docs/brief.md` o `docs/srd.md`. Si nadie lo dice,
   recomienda Vercel: el plan Hobby es gratis, detecta Vite y Next.js solo, y
   da una vista previa por PR. Para Netlify o Cloudflare Pages los pasos son
   los mismos con otros nombres.
4. **Lo que hace la persona.** Dale los pasos exactos y espera a que termine:
   1. Crear la cuenta en vercel.com con GitHub.
   2. **Import Git Repository** e instalar la app de Vercel en GitHub dando
      acceso **solo a este repo**, no a todos.
   3. Importar el repo y revisar lo que Vercel detecta: el framework, el
      comando de build (el de `factory.json` → `commands.build`) y la
      carpeta de salida del paso 2.
   4. Cargar las variables de entorno del paso 2, si hay.
   5. **Deploy**, y pegarte la URL de producción.
5. **Verifica producción.** Antes, avísale que vas a pedir permiso para salir
   a internet (el `curl` y las pruebas contra la URL): en modo automático
   puede negarse. Si se niega, no lo rodees: pídele que abra la URL en
   escritorio y en el celular, y anota en el PR lo que no verificaste.
   - `curl -sI <url>` responde 200.
   - Si las pruebas del proyecto leen `APP_URL` (búscalo en `tests/`),
     córrelas contra producción:
     `APP_URL=<url> FABRICA_IGNORE_SNAPSHOTS=1 fabrica-cmd e2e`. Una prueba
     que solo vale en el servidor de desarrollo (un script `/src/...`, el
     cliente de Vite) falla aquí sin que sea un problema: dilo así y no la
     cuentes como fallo.
   - Si algo falla de verdad, para y explica qué.
6. **Guarda la URL.** En una rama `publicar`, `factory.json` → `prodUrl` con
   la URL, y una línea con ella en el `README.md` del proyecto. Commit y PR;
   el merge es de la persona. Si `docs/plan-maestro.md` tiene una fila de
   publicación, márcala hecha en el mismo PR y cierra su issue, si la hay.
7. **Resume:** la URL, que cada push a la rama base publica solo, que cada PR
   trae su vista previa, y lo que quedó sin verificar.

## App de Expo (EAS)

Una app no tiene URL: se entrega como un build de EAS (la nube de Expo) que
la persona instala en el teléfono desde un link. Los pasos de abajo cubren
Android con distribución interna (un APK, sin Play Store). iPhone va por
TestFlight y tiene su propia sección, al final: pide una cuenta de Apple.

Los perfiles de `eas.json` que espera la fábrica:

- `development`: el dev build de `pnpm android`, con Metro en la laptop.
- `demo`: un build que se instala sin la laptop y trae los datos de prueba
  adentro (`env.EXPO_PUBLIC_DEMO = "1"`), para probar la app y el reparto
  antes de que exista la API. Va con otro paquete, otro nombre y una marca
  DEMO visible, para que nunca reemplace a la app real.
- `production`: la app de los usuarios, con `env.EXPO_PUBLIC_API_URL` en
  https hacia la API publicada y sin `EXPO_PUBLIC_DEMO`.

Los perfiles, el flag de los datos de prueba y la marca DEMO son código de
la app: si faltan, van por una issue (`/fabrica:write-ticket`) y el worker los
hace con sus tests. Este skill no los escribe.

1. **El perfil.** El del argumento (`demo` o `production`). Si no hay,
   `demo` mientras la API no esté publicada, y si no, `production`.
2. **El chequeo de `eas.json`.** `fabrica-eas-check <perfil>`. Si falla,
   muestra la lista: cada punto es código de la app y va en la issue. No
   lances un build que no pasa.
3. **Las variables.** Lo de `env` en `eas.json` se commitea, y todo
   `EXPO_PUBLIC_*` queda dentro del APK, a la vista de quien lo abra: ahí van
   solo URLs y flags, nunca un secreto. Un secreto (el token de Sentry, una
   clave de un servicio) lo carga la persona con `eas env:create`; tú solo le
   dices el nombre.
   Un perfil con `environment` toma las variables de EAS, y solo el builder
   de EAS las tiene: `eas build` desde la laptop evalúa `app.config` antes
   de subir, sin ellas. Si la config corta cuando falta la URL, pásala en la
   terminal (`EXPO_PUBLIC_API_URL=https://api.ejemplo.com eas build ...`) o
   haz que esa guardia solo corra en el builder
   (`process.env.EAS_BUILD === "true"`), en una issue (mobile #224).
4. **Lo que hace la persona.** Dale los pasos exactos y espera a que
   termine, en su terminal, con `!` delante para que la salida llegue aquí:
   1. Crear la cuenta en expo.dev. Si la app es de una empresa, mejor una
      organización desde el inicio, a nombre del negocio: el proyecto, la
      clave y los builds quedan en ella y no en una cuenta personal.
   2. `! eas login`.
      Después corre tú `eas whoami`: la organización que nombró la persona
      tiene que estar en **Accounts**. Si no está, para: entró con otro
      usuario, o ese usuario no es miembro de la organización. No crees el
      proyecto en la cuenta personal sin preguntarle.
      Nunca pidas ni escribas en el chat un `EXPO_TOKEN`, una contraseña ni la
      clave.
5. **El proyecto en EAS.** Si la config no tiene `extra.eas.projectId`, en
   una rama `publicar`: pon `owner` con la organización y corre
   `eas init --non-interactive --force`. Con `app.json`, `eas init` escribe
   el `owner` y el `projectId` solo. Con `app.config.*` (config dinámica) no
   puede: crea el proyecto e imprime el `projectId`, y tú lo agregas a mano
   como `extra.eas.projectId`. Comprueba con `eas project:info` y con
   `npx expo config --json` en cada perfil, y abre el PR. El build sale de la
   rama base: espera a que se mergee.
6. **El build.** Avísale antes que sale a internet y sube el repo de
   trabajo: el árbol tiene que estar limpio y en la rama base actualizada.
   `eas build -p android --profile <perfil> --non-interactive --no-wait`.
   El primero de cada paquete genera la clave de firma (el keystore) y la
   guarda en EAS, sin preguntar. Sigue el build con
   `eas build:view <id> --json` hasta `FINISHED`. El link para instalar es
   la página del build
   (`https://expo.dev/accounts/<owner>/projects/<slug>/builds/<id>`, con su
   QR), no el `.apk` de `artifacts.buildUrl`.
7. **El respaldo de la clave.** Sin ella, ninguna versión futura se instala
   encima de la que tienen los teléfonos. La persona la descarga con
   `eas credentials -p android` (perfil, **Keystore**, **Download**) desde
   una carpeta fuera del repo: el comando deja el `.jks` donde se corre, y
   si ya hay uno renombra el viejo a `_OLD_N` en vez de pisarlo. Va con las
   tres contraseñas que muestra a su gestor de contraseñas. Si quedó un
   `.jks` en el proyecto, sácalo antes de cualquier commit.
8. **La prueba en el teléfono.** No hay `curl` que la reemplace: la persona
   instala la app desde el link (en Android, permitir instalar desde esa
   fuente) y recorre la lista. Ármala desde la spec y el plan maestro, y
   siempre con estos puntos:
   - se instala desde el link y abre sin cerrarse; en `demo`, la marca DEMO
     se ve y la app convive con la de producción;
   - entrar, cerrar la app a la fuerza y volver a abrir: la sesión sigue;
   - cada flujo de las épicas, con los permisos que pide (cámara, ubicación,
     archivos): aceptar, negar y volver desde los ajustes;
   - sin red (modo avión) y al volver la red;
   - la letra del sistema al máximo y TalkBack en las pantallas principales;
   - lo que el traspaso de la última épica dejó sin verificar.
     Lo que el build `demo` no puede probar (la API real, las subidas, el GPS
     mandando posiciones), dilo así y déjalo para el build `production`.
9. **Guarda el link.** En una rama `publicar`, `factory.json` →
   `distribution`: `{ "kind": "eas", "profile": "<perfil>", "installUrl":
"<página del build>" }`, y `docs/distribucion.md` con el proyecto de EAS,
   los perfiles, el build actual con su link, cómo instalarlo, cómo armar
   uno nuevo, dónde está la clave y qué falta para producción. Commit y PR;
   el merge es de la persona. Anota en el PR lo que no se probó en el
   teléfono.
10. **Resume:** el link, el perfil, qué se probó en el teléfono y qué no, y
    que cada versión nueva es otro `eas build` (el número de versión sube
    solo). Si el proyecto usa `expo-updates`, un arreglo de JS sale con
    `eas update --channel <perfil> --environment <perfil>`: sin
    `--environment`, `eas update` toma las variables de la máquina local y
    puede mandarles a los usuarios la URL de localhost o los datos de prueba.

### iPhone (TestFlight)

Un iPhone no instala una app desde un link como Android. El camino es
TestFlight, para la persona y para los usuarios de prueba. El ad hoc pide
registrar cada iPhone antes de cada build, y con más de un par de personas
no sirve. La CI no prueba nada en iOS: la pasada en un iPhone real es
obligatoria.

1. **La cuenta de Apple.** Es de la persona: Apple Developer Program,
   99 USD al año. Individual sale en uno o dos días y la tienda muestra su
   nombre. Organización pide la empresa registrada y su número D-U-N-S, tarda
   semanas y muestra el nombre de la empresa. Se puede empezar como
   individual y migrar después sin pagar dos veces. Que la elija ella: no
   sigas sin la cuenta activa.
2. **La app y `eas.json`.** Son código de la app y van por una issue:
   - en la variante demo, también `ios.bundleIdentifier` con `.demo`: si no,
     el demo pisa a la app real en el iPhone;
   - un perfil `<perfil>-testflight` (por ejemplo `demo-testflight`) que
     extiende al de Android con `distribution: "store"`, y su perfil de
     `submit` con `ios`;
   - `ios.config.usesNonExemptEncryption: false` si la app solo usa HTTPS,
     para que App Store Connect no pregunte por el cifrado en cada subida;
   - los permisos de iOS que use la app (ubicación en segundo plano con
     `isIosBackgroundLocationEnabled`, cámara, fotos).

   `fabrica-eas-check demo-testflight` lo revisa; un perfil `demo-*` es demo
   y trae los datos de prueba.

3. **Lo que hace la persona, una sola vez.** El primer build y el primer
   envío piden entrar con su Apple ID y el código de dos pasos, y eso no se
   puede hacer desde aquí. En su propia terminal, desde la rama base al día:
   1. `eas build -p ios --profile demo-testflight`: entra con su Apple ID y
      deja que EAS genere el certificado y el perfil de aprovisionamiento.
      Este build registra el bundle id `.demo` en su cuenta de Apple.
   2. **Antes del primer envío**, crea la app en App Store Connect a mano:
      Apps, "+", New App, plataforma iOS, un nombre que no esté tomado en la
      tienda (por ejemplo "<App> Demo"), y como Bundle ID el bundle id de la
      variante (`<paquete>.demo`). Te pasa el número de la URL de la app,
      `appstoreconnect.apple.com/apps/<número>/`. No dejes que lo haga
      `eas submit`: evalúa `app.config` sin el env del perfil de build, crea
      la app con el bundle de producción, y Apple descarta el build `.demo`
      sin mostrarlo en TestFlight. La página del envío en expo.dev tampoco
      trae ese número.
   3. Tú anotas el número como `ascAppId` en el perfil de `submit`
      (`submit.demo-testflight.ios.ascAppId`), en una rama `publicar`, y
      mergeas el PR. `fabrica-eas-check` avisa mientras falte.
   4. Con eso en la rama base, `eas submit -p ios --profile demo-testflight
--latest`: deja que EAS genere la clave de la API de App Store Connect.

   Nunca pidas ni escribas en el chat el Apple ID, la contraseña ni el
   código.

4. **Los builds siguientes.** Con las credenciales y la clave en EAS, los
   lanzas tú:
   `eas build -p ios --profile demo-testflight --non-interactive --no-wait`,
   lo sigues con `eas build:view <id> --json` hasta `FINISHED`, y lo envías
   aparte:
   `eas submit -p ios --profile demo-testflight --id <id> --non-interactive`.
   No uses `--auto-submit`: con `--non-interactive` falla porque no puede
   elegir la clave de App Store Connect (mobile #224). El número de build
   sube solo (`autoIncrement`).
5. **TestFlight.** En App Store Connect, la persona:
   - se agrega como tester interno (hasta 100 usuarios de App Store Connect,
     sin revisión de Apple);
   - para los demás, crea un grupo externo con link público (hasta 10.000).
     El primer build pasa por la revisión beta de Apple, más o menos un día;
     en **Test Information** van el usuario de prueba, un contacto y qué
     probar.

   Un build vive 90 días en TestFlight: antes de que venza hay que subir uno
   nuevo.

6. **La prueba en el iPhone.** La misma lista de Android, con VoiceOver en
   vez de TalkBack y el tamaño de texto del sistema al máximo. La ubicación
   en iOS se pide en dos pasos ("Mientras se usa" y después "Siempre"):
   prueba los dos, negarlos, y volver desde los ajustes.
7. **Guarda el link.** El link público de TestFlight va en
   `docs/distribucion.md` junto al de Android, con los 90 días y cómo subir
   un build nuevo.
