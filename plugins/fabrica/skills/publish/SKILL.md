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
la persona instala en el teléfono desde un link. Esta sección cubre Android
con distribución interna (un APK, sin Play Store). iOS necesita una cuenta de
Apple y queda fuera.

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
4. **Lo que hace la persona.** Dale los pasos exactos y espera a que
   termine, en su terminal, con `!` delante para que la salida llegue aquí:
   1. Crear la cuenta en expo.dev. Si la app es de una empresa, mejor una
      organización desde el inicio: el proyecto queda a su nombre.
   2. `! eas login`.
   3. `! eas init`, si `app.json` (o `app.config.*`) no tiene
      `extra.eas.projectId`. Escribe el `projectId` y el `owner`: ese cambio
      va en una rama `publicar` y por PR.
   4. El primer build de cada paquete lo corre ella, interactivo:
      `! eas build -p android --profile <perfil>`. Ese build genera la clave
      de firma (el keystore) y la guarda en EAS. Pídele que la respalde
      después con `eas credentials` en su gestor de contraseñas: sin esa
      clave, ninguna versión futura se instala encima de la que tienen los
      teléfonos.
      Nunca pidas ni escribas en el chat un `EXPO_TOKEN`, una contraseña ni la
      clave.
5. **Los builds siguientes.** Con la clave ya en EAS, puedes lanzarlos tú:
   `eas build -p android --profile <perfil> --non-interactive`. Avísale antes
   que sale a internet y sube el repo de trabajo: el árbol tiene que estar
   limpio y en la rama base actualizada. Al terminar, EAS da el link de
   instalación.
6. **La prueba en el teléfono.** No hay `curl` que la reemplace: la persona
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
7. **Guarda el link.** En una rama `publicar`, `factory.json` →
   `distribution`: `{ "kind": "eas", "profile": "<perfil>", "installUrl":
"<link>" }`, y una línea en el `README.md` con cómo instalarla. Commit y
   PR; el merge es de la persona. Anota en el PR lo que no se probó en el
   teléfono.
8. **Resume:** el link, el perfil, qué se probó en el teléfono y qué no, y
   que cada versión nueva es otro `eas build` (el número de versión sube
   solo). Si el proyecto usa `expo-updates`, un arreglo de JS sale con
   `eas update --channel <perfil> --environment <perfil>`: sin
   `--environment`, `eas update` toma las variables de la máquina local y
   puede mandarles a los usuarios la URL de localhost o los datos de prueba.
