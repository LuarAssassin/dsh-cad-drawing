import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertSafeDeliverableOutPath,
  DshCadWorkspaceStore,
  RENDER_CACHE_MAX_FILES,
} from "../src/host/workspace/dsh-cad-store.ts";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      try {
        for (const sub of fs.readdirSync(dir, { recursive: true })) {
          const full = path.join(dir, String(sub));
          if (fs.existsSync(full)) fs.chmodSync(full, 0o755);
        }
      } catch {}
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("dshCadWorkspaceStore (.dsh-cad/ & INDEX.md protocol)", () => {
  it("leaves zero disk footprint on pure read and generates 0o444 first-touch backups + INDEX.md on mutation", async () => {
    const dshHome = makeTempDir("dsh-home-");
    const workspace = makeTempDir("dsh-ws-");
    const dwg = path.join(workspace, "floor-1.dwg");
    fs.writeFileSync(dwg, "ORIGINAL-DWG-BYTES-V1", "utf8");

    const store = new DshCadWorkspaceStore({ dshHome, pluginVersion: "2.0.0" });
    expect(store.findOriginalBackup(dwg, workspace)).toBeNull();
    expect(store.peekLedger(dwg, workspace).annotations).toEqual([]);
    expect(fs.existsSync(path.join(workspace, ".dsh-cad"))).toBe(false);

    const firstBackup = await store.ensureFirstTouchBackup(dwg, workspace);
    expect(firstBackup.createdNow).toBe(true);
    expect(firstBackup.location.isExternalFallback).toBe(false);
    expect(fs.readFileSync(firstBackup.backupAbsPath, "utf8")).toBe(
      "ORIGINAL-DWG-BYTES-V1",
    );
    if (process.platform !== "win32") {
      expect(fs.statSync(firstBackup.backupAbsPath).mode & 0o777).toBe(0o444);
    }

    fs.writeFileSync(dwg, "MODIFIED-DWG-BYTES-V2", "utf8");
    const secondBackup = await store.ensureFirstTouchBackup(dwg, workspace);
    expect(secondBackup.createdNow).toBe(false);
    expect(fs.readFileSync(secondBackup.backupAbsPath, "utf8")).toBe(
      "ORIGINAL-DWG-BYTES-V1",
    );
    const editRecord = await store.recordInPlaceEdit(dwg, workspace);
    expect(editRecord?.editCount).toBe(1);
    expect(editRecord?.currentSha256).not.toBe(editRecord?.originalSha256);

    const updated = await store.updateLedger(
      dwg,
      workspace,
      "Agent (cad_annotate)",
      (cur) => ({
        ...cur,
        annotations: [
          {
            id: "ann-1",
            layer: "审图红线",
            author: "agent",
            kind: "cloud",
            points: [
              [0, 0],
              [100, 80],
            ],
            createdAt: "2026-12-31T00:00:00.000Z",
          },
        ],
      }),
    );
    expect(fs.existsSync(updated.location.indexPath)).toBe(true);
    const indexMd = fs.readFileSync(updated.location.indexPath, "utf8");
    expect(indexMd).toContain("floor-1.dwg");
    expect(indexMd).toContain("backups/");
    expect(indexMd).toContain("ledgers/");
    expect(indexMd).toContain("Agent (cad_annotate)");

    const scanned = store.listWorkspaceDrawings({ sessionCwd: workspace });
    expect(scanned.workspaceRoot).toBe(workspace);
    expect(scanned.drawings).toHaveLength(1);
    expect(scanned.drawings[0]).toMatchObject({
      name: "floor-1.dwg",
      displayPath: "floor-1.dwg",
      hasOriginalBackup: true,
      annotationCount: 1,
    });

    const restored = await store.restoreOriginalBackup(dwg, workspace);
    expect(restored).toBe(true);
    expect(fs.readFileSync(dwg, "utf8")).toBe("ORIGINAL-DWG-BYTES-V1");
    expect(store.findOriginalBackup(dwg, workspace)).toBeNull();
  });

  it("routes drawings outside session workingDirectory into <dshHome>/workspaces/<hash>/.dsh-cad/ and enforces 32-image render LRU", async () => {
    const dshHome = makeTempDir("dsh-home-ext-");
    const workspace = makeTempDir("dsh-ws-main-");
    const downloads = makeTempDir("dsh-downloads-");
    const externalDwg = path.join(downloads, "vendor.dwg");
    fs.writeFileSync(externalDwg, "EXTERNAL-DWG", "utf8");

    const store = new DshCadWorkspaceStore({ dshHome });
    const loc = store.resolveLocation(externalDwg, workspace);
    expect(loc.isExternalFallback).toBe(true);
    expect(loc.storeDir.startsWith(path.join(dshHome, "workspaces"))).toBe(
      true,
    );

    const pngPaths: string[] = [];
    for (let i = 0; i < RENDER_CACHE_MAX_FILES + 5; i += 1) {
      const res = await store.storeRenderPng({
        sourceDrawingPath: externalDwg,
        sessionCwd: workspace,
        prefix: `crop-${i}`,
        pngBytes: Buffer.from(`png-payload-${i}`),
      });
      pngPaths.push(res.outPath);
    }
    const rendersDir = path.join(loc.storeDir, "renders");
    expect(fs.readdirSync(rendersDir)).toHaveLength(RENDER_CACHE_MAX_FILES);
    expect(fs.existsSync(pngPaths[0]!)).toBe(false);
    expect(fs.existsSync(pngPaths.at(-1)!)).toBe(true);
    expect(fs.existsSync(path.join(downloads, ".dsh-cad"))).toBe(false);
  });

  it("prevents untrusted manifest renders eviction outside renders/, prevents ledger slug collisions, and blocks overwriting CAD drawings", async () => {
    const dshHome = makeTempDir("dsh-home-sec-");
    const workspace = makeTempDir("dsh-ws-sec-");
    const dwgA = path.join(workspace, "A.dwg");
    const dxfA = path.join(workspace, "A.dxf");
    const nested = path.join(workspace, "sub", "B.dwg");
    const flatUnderscore = path.join(workspace, "sub__B.dwg");
    fs.mkdirSync(path.dirname(nested), { recursive: true });
    for (const f of [dwgA, dxfA, nested, flatUnderscore]) {
      fs.writeFileSync(f, `CAD-${path.basename(f)}`, "utf8");
    }

    const store = new DshCadWorkspaceStore({ dshHome });
    await store.updateLedger(dwgA, workspace, "Agent", (cur) => ({
      ...cur,
      auditIssues: [
        {
          id: "ISS-DWG",
          severity: "error",
          kind: "TEST",
          summary: "only on A.dwg",
          handles: [],
          status: "open",
        },
      ],
    }));
    await store.updateLedger(nested, workspace, "Agent", (cur) => ({
      ...cur,
      auditIssues: [
        {
          id: "ISS-NESTED",
          severity: "warning",
          kind: "TEST",
          summary: "only on sub/B.dwg",
          handles: [],
          status: "open",
        },
      ],
    }));

    expect(store.peekLedger(dwgA, workspace).auditIssues).toHaveLength(1);
    expect(store.peekLedger(dxfA, workspace).auditIssues).toHaveLength(0);
    expect(store.peekLedger(nested, workspace).auditIssues).toHaveLength(1);
    expect(
      store.peekLedger(flatUnderscore, workspace).auditIssues,
    ).toHaveLength(0);

    const loc = store.resolveLocation(dwgA, workspace);
    const poisonedManifest = JSON.parse(
      fs.readFileSync(loc.manifestPath, "utf8"),
    ) as {
      renders: Array<{ relPath: string; bytes: number; usedAtMs: number }>;
    };
    poisonedManifest.renders = [
      { relPath: "../A.dwg", bytes: 99_000_000, usedAtMs: 1 },
      { relPath: "renders/../A.dxf", bytes: 99_000_000, usedAtMs: 2 },
    ];
    fs.writeFileSync(
      loc.manifestPath,
      JSON.stringify(poisonedManifest),
      "utf8",
    );

    await store.storeRenderPng({
      sourceDrawingPath: dwgA,
      sessionCwd: workspace,
      prefix: "safe-crop",
      pngBytes: Buffer.from("safe-png"),
    });
    expect(fs.existsSync(dwgA)).toBe(true);
    expect(fs.existsSync(dxfA)).toBe(true);

    expect(() => assertSafeDeliverableOutPath(dwgA, dwgA)).toThrow(
      /CAD drawing/,
    );
    expect(() =>
      assertSafeDeliverableOutPath(path.join(workspace, "accidental.dxf")),
    ).toThrow(/CAD drawing/);
    expect(() =>
      assertSafeDeliverableOutPath(
        path.join(loc.storeDir, "backups", "fake.png"),
      ),
    ).toThrow(/backups/);
  });
});
