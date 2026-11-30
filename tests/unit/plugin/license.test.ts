import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PLUGIN_ROOT, REPO_ROOT } from "../../support/plugin-paths";

/**
 * La fábrica se publica con la PolyForm Noncommercial 1.0.0. Quien instala el
 * plugin recibe solo `plugins/fabrica/`, así que la licencia tiene que viajar
 * también ahí, no solo en la raíz del repo.
 */

const SPDX = "PolyForm-Noncommercial-1.0.0";
const NOTICE =
  "Required Notice: Copyright (c) 2026 Camilo Gomez Restrepo and Ivan Andres Gutierrez Agudelo";

function read(file: string): string {
  return readFileSync(file, "utf8");
}

describe("licencia", () => {
  it.each([REPO_ROOT, PLUGIN_ROOT])(
    "%s/LICENSE trae el aviso y el texto de PolyForm Noncommercial",
    (root) => {
      const license = path.join(root, "LICENSE");
      expect(existsSync(license)).toBe(true);
      const text = read(license);
      expect(text).toContain(NOTICE);
      expect(text).toContain("# PolyForm Noncommercial License 1.0.0");
      expect(text).toContain("speckit-bundle/");
    },
  );

  it("las dos copias de LICENSE son iguales", () => {
    expect(read(path.join(PLUGIN_ROOT, "LICENSE"))).toBe(
      read(path.join(REPO_ROOT, "LICENSE")),
    );
  });

  it.each([
    path.join(REPO_ROOT, "package.json"),
    path.join(PLUGIN_ROOT, ".claude-plugin/plugin.json"),
  ])("%s declara la licencia", (manifest) => {
    expect(JSON.parse(read(manifest)).license).toBe(SPDX);
  });

  it("Spec Kit conserva su licencia MIT", () => {
    const mit = read(path.join(PLUGIN_ROOT, "speckit-bundle/LICENSE-spec-kit"));
    expect(mit).toContain("MIT License");
  });
});
