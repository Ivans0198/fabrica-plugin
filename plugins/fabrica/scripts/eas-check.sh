#!/usr/bin/env bash
# Revisa el eas.json de una app de Expo antes de un build de /fabrica:publish.
#
#   eas-check.sh [perfil]
#
# Sin perfil revisa todos los de build.*, salvo development. Lo que exige:
#   - cli.appVersionSource "remote", y autoIncrement en cada perfil: con el
#     mismo versionCode, Android no deja instalar el build nuevo encima;
#   - android.buildType "apk" en los perfiles internal: un AAB solo lo
#     instala Play Store;
#   - los perfiles demo y demo-* (demo-testflight, el de iOS) traen
#     EXPO_PUBLIC_DEMO=1 (los datos de prueba adentro); ningún otro lo trae;
#   - ningún perfil, salvo development, arma para el simulador de iOS: ese
#     build no se instala en un iPhone;
#   - los demás perfiles apuntan EXPO_PUBLIC_API_URL a https y no a la
#     máquina local (localhost, 127.*, 10.0.2.2);
#   - ninguna variable de env tiene nombre de secreto: eas.json se commitea
#     y EXPO_PUBLIC_* queda dentro del APK. Los secretos van con
#     `eas env:create`, que corre la persona.
# Y avisa, sin fallar, cuando una variante (env.APP_VARIANT) va a la tienda
# sin submit.<perfil>.ios.ascAppId: eas submit evalúa app.config sin el env
# del perfil de build y crearía la app de App Store Connect con el bundle de
# producción. Apple descarta el build sin mostrarlo en TestFlight.
# Resuelve "extends" entre perfiles.
#
# Sale con 0 si todo cumple, 1 con la lista de problemas, 64 si el uso está mal.

set -euo pipefail

[ "$#" -le 1 ] || { sed -n '4p' "${BASH_SOURCE[0]}" | sed 's/^# *//' >&2; exit 64; }
profile="${1:-}"

command -v jq >/dev/null || { echo "❌ Falta jq" >&2; exit 1; }
top=$(git rev-parse --show-toplevel 2>/dev/null) || top=$(pwd)
eas="$top/eas.json"
[ -f "$eas" ] || {
  echo "❌ No hay eas.json en $top. Créalo con los perfiles demo y production (ver /fabrica:publish)." >&2
  exit 1
}
jq -e . "$eas" > /dev/null 2>&1 || { echo "❌ eas.json no es JSON válido" >&2; exit 1; }

if [ -n "$profile" ]; then
  jq -e --arg p "$profile" '.build[$p] != null' "$eas" > /dev/null || {
    echo "❌ eas.json no tiene el perfil \"$profile\" en build." >&2
    exit 1
  }
  profiles="$profile"
else
  profiles=$(jq -r '.build // {} | keys[] | select(. != "development")' "$eas")
fi

problems=$(jq -r --arg list "$profiles" '
  def resolved($name; $seen):
    (.build[$name] // {}) as $p
    | if ($p.extends // null) != null and ($seen | index($p.extends) | not)
      then resolved($p.extends; $seen + [$name]) * ($p | del(.extends))
      else $p | del(.extends) end;
  def local_url: test("^https?://(localhost|127\\.|10\\.0\\.2\\.2|0\\.0\\.0\\.0)");
  . as $root
  | (if (.cli.appVersionSource // "") != "remote"
     then "cli.appVersionSource tiene que ser \"remote\": EAS lleva el versionCode y autoIncrement lo sube en cada build."
     else empty end),
    ($list | split("\n")[] | select(length > 0) as $name
     | ($root | resolved($name; [])) as $p
     | ($p.env // {}) as $env
     | (if $p.autoIncrement != true
        then "\($name): falta autoIncrement: true. Con el mismo número de build (versionCode en Android, buildNumber en iOS), el teléfono no instala el build nuevo encima del anterior y TestFlight lo rechaza."
        else empty end),
       (if ($p.distribution // "store") == "internal" and ($p.android.buildType // "") != "apk"
        then "\($name): distribution internal sin android.buildType \"apk\": un AAB solo lo instala Play Store."
        else empty end),
       (if $p.ios.simulator == true
        then "\($name): ios.simulator arma para el simulador de la Mac, y ese build no se instala en un iPhone. Es solo para development."
        else empty end),
       (if $p.developmentClient == true
        then "\($name): developmentClient es solo para development; un build para instalar no lo lleva."
        else empty end),
       # Un demo-* con environment de EAS y sin EXPO_PUBLIC_DEMO es una demo
       # contra la API real: la URL sale de las variables de EAS (mobile #224).
       (if ($name | test("^demo(-|$)"))
           and ((($p.environment // "") == "") or ($env | has("EXPO_PUBLIC_DEMO"))) then
          (if ($env.EXPO_PUBLIC_DEMO // "") != "1"
           then "\($name): falta env.EXPO_PUBLIC_DEMO = \"1\": sin él, el build sale sin los datos de prueba y sin back."
           else empty end)
        else
          (if ($env | has("EXPO_PUBLIC_DEMO"))
           then "\($name): trae EXPO_PUBLIC_DEMO. Solo los perfiles demo y demo-* llevan los datos de prueba."
           else empty end),
          (($env.EXPO_PUBLIC_API_URL // "") as $url
           | if $url == "" and ($p.environment // "") != "" then empty
             elif $url == "" then "\($name): falta env.EXPO_PUBLIC_API_URL con la URL de la API, o un environment de EAS que la tenga."
             elif ($url | startswith("https://") | not) then "\($name): EXPO_PUBLIC_API_URL (\($url)) tiene que ser https: un build release no permite HTTP en claro."
             elif ($url | local_url) then "\($name): EXPO_PUBLIC_API_URL (\($url)) apunta a la máquina local, no a una API publicada."
             else empty end)
        end),
       ($env | keys[]
        | select(test("SECRET|TOKEN|PASSWORD|PRIVATE|_KEY$"; "i"))
        | "\($name): env.\(.) parece un secreto. eas.json se commitea y EXPO_PUBLIC_* queda dentro del APK: la persona lo carga con eas env:create.")
    )
' "$eas")

warnings=$(jq -r --arg list "$profiles" '
  def resolved($name; $seen):
    (.build[$name] // {}) as $p
    | if ($p.extends // null) != null and ($seen | index($p.extends) | not)
      then resolved($p.extends; $seen + [$name]) * ($p | del(.extends))
      else $p | del(.extends) end;
  . as $root
  | $list | split("\n")[] | select(length > 0) as $name
  | ($root | resolved($name; [])) as $p
  | (if ($p.environment // "") != "" and (($p.env // {}).EXPO_PUBLIC_API_URL // "") == ""
        and (($p.env // {}).EXPO_PUBLIC_DEMO // "") != "1"
     then "\($name): la URL de la API sale del environment \"\($p.environment)\" de EAS. Comprueba que esté: eas env:list --environment \($p.environment)."
     else empty end),
    ($p
  | select(($p.distribution // "store") == "store"
           and ($p.env.APP_VARIANT // "") != ""
           and (($root.submit[$name].ios.ascAppId // "") | tostring) == "")
  | "\($name): falta submit.\($name).ios.ascAppId. Sin él, eas submit crea la app de App Store Connect con el bundle de producción y Apple descarta el build de la variante sin mostrarlo. Antes del primer envío, la persona crea la app en App Store Connect (Apps, +, New App) con el bundle id de la variante, y su número (el de /apps/<número>/ en la URL) va en ascAppId.")
' "$eas")
if [ -n "$warnings" ]; then
  echo "⚠️  Antes de enviar a la tienda:" >&2
  printf '%s\n' "$warnings" | sed 's/^/  - /' >&2
fi

if [ -n "$problems" ]; then
  echo "❌ eas.json no está listo para el build:" >&2
  printf '%s\n' "$problems" | sed 's/^/  - /' >&2
  exit 1
fi
echo "✅ eas.json listo para: $(printf '%s' "$profiles" | tr '\n' ' ')"
