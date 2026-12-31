import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { PLUGIN_VERSION } from "../src/shared/types.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

function readRel(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("dSH bundle manifest, locales, Skill, and official preview SVGs", () => {
  it("enforces zero @deepseek-ai/* runtime/peer deps and complete bundle fields", () => {
    const pkg = JSON.parse(readRel("package.json")) as {
      name: string;
      version: string;
      license: string;
      main: string;
      icon: string;
      engines: { node: string; dsh: string };
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      exports: Record<string, string>;
      dsh: {
        bundle: { patch: string };
        client: { platform: string; inject: string[] };
      };
    };

    expect(pkg.name).toBe("dsh-cad-drawing");
    expect(pkg.version).toBe(PLUGIN_VERSION);
    expect(pkg.license).toBe("MIT");
    expect(pkg.main).toBe("./dist/index.js");
    expect(pkg.icon).toBe("./icon.svg");
    expect(pkg.engines).toEqual({ node: ">=22.0.0", dsh: ">=0.3.0-rc.1" });
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
    expect(Object.keys(pkg.peerDependencies ?? {})).toEqual([]);
    expect(pkg.dsh.bundle.patch).toBe("./cordis.patch.yml");
    expect(pkg.dsh.client.platform).toBe("web");
    expect(pkg.dsh.client.inject).toContain(
      "@deepseek-ai/dsh-client-ui-settings",
    );
    expect(pkg.dsh.client.inject).toContain(
      "@deepseek-ai/dsh-client-ui-sidebar-right",
    );
    expect(pkg.dsh.client.inject).toContain("@deepseek-ai/dsh-client-ui-tool");
    expect(pkg.exports["./client"]).toBe("./dist/client.js");
    expect(pkg.exports["./cordis.patch.yml"]).toBe("./cordis.patch.yml");
    expect(pkg.exports["./locale/*.json"]).toBe("./locale/*.json");
    expect(pkg.exports["./icon"]).toBe("./icon.svg");

    const patch = readRel("cordis.patch.yml");
    expect(patch).toMatch(/id:\s*dsh-cad-drawing/);
    expect(patch).toMatch(/name:\s*['"]dsh-cad-drawing['"]/);
  });

  it("validates bilingual preview SVGs against official DeepSeek Harness rules", () => {
    const enSvg = readRel("docs/preview.svg");
    const zhSvg = readRel("docs/preview.zh.svg");

    expect(enSvg).not.toBe(zhSvg);

    const combinedBytes =
      Buffer.byteLength(enSvg, "utf8") + Buffer.byteLength(zhSvg, "utf8");
    expect(combinedBytes).toBeLessThan(1024 * 1024);

    for (const svg of [enSvg, zhSvg]) {
      expect(svg).toMatch(/width="640"/);
      expect(svg).toMatch(/height="360"/);
      expect(svg).toMatch(/viewBox="0 0 640 360"/);
      expect(svg).not.toMatch(/<script\b/i);
      expect(svg).not.toMatch(/<style\b/i);
      expect(svg).not.toMatch(/<text\b/i);
      expect(svg).not.toMatch(/<foreignObject\b/i);
      expect(svg).not.toMatch(/<animate\b/i);
      expect(svg).not.toMatch(/\son[a-z]+\s*=/i);
      expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/i);
    }

    const detailEn = readRel("docs/DETAIL.md").trim();
    const detailZh = readRel("docs/DETAIL.zh.md").trim();
    expect(
      detailEn.startsWith("![CAD Drawings plugin preview](preview.svg)"),
    ).toBe(true);
    expect(detailZh.startsWith("![CAD 图纸插件功能预览](preview.zh.svg)")).toBe(
      true,
    );
    expect(detailEn).toContain("cad_viewer");
    expect(detailEn).toContain("cad_inspect");
    expect(detailEn).toContain("10,000×");
    expect(detailEn).not.toContain("核心能力");
    expect(detailZh).toContain("cad_viewer");
    expect(detailZh).toContain("cad_inspect");
    expect(detailZh).toContain("10,000×");
    expect(detailZh).not.toContain("## English");

    const icon = readRel("icon.svg");
    expect(icon).toContain("#2563EB");
    expect(icon).not.toMatch(/<(script|style|text|foreignObject)\b/i);
  });

  it("validates matching bilingual locale keys and SKILL.md SOP", () => {
    const en = JSON.parse(readRel("locale/en.json")) as Record<
      string,
      Record<string, string>
    >;
    const zh = JSON.parse(readRel("locale/zh.json")) as Record<
      string,
      Record<string, string>
    >;
    expect(en.meta?.title).toBe("CAD Drawings");
    expect(zh.meta?.title).toBe("CAD 图纸");
    expect(en.meta?.detail).toBe("docs/DETAIL.md");
    expect(zh.meta?.detail).toBe("docs/DETAIL.zh.md");
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort());
    for (const section of Object.keys(en)) {
      expect(Object.keys(en[section] ?? {}).sort()).toEqual(
        Object.keys(zh[section] ?? {}).sort(),
      );
    }

    const skill = readRel("docs/SKILL.md");
    expect(skill).toContain("cad_viewer");
    expect(skill).toContain("cad_inspect");
    expect(skill).toContain("cad_query");
    expect(skill).toContain("cad_audit");
    expect(skill).toContain("cad_annotate");
    expect(skill).toContain("cad_export");
    expect(skill.toLowerCase()).not.toContain("100% offline");
  });
});
