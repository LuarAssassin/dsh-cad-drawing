import type { FetchLike } from "../src/host/bootstrap/binary-manager.ts";
import type { BinaryStatus } from "../src/shared/types.ts";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  BinaryManager,
  getCachedBinaryPath,
  mapPlatformAssetName,
  parseSha256Sums,
} from "../src/host/bootstrap/binary-manager.ts";
import {
  DEFAULT_CLI_VERSION,
  FALLBACK_RELEASE_BASE_URL,
  PRIMARY_RELEASE_BASE_URL,
} from "../src/shared/types.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-miaotu-bin-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function createStreamResponse(bytes: Uint8Array, status = 200): Response {
  const half = Math.max(1, Math.floor(bytes.byteLength / 2));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, half));
      controller.enqueue(bytes.slice(half));
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "content-length": String(bytes.byteLength) },
  });
}

describe("binaryManager", () => {
  it("resolves binary in strict custom -> env -> cache order", () => {
    const root = makeTempDir();
    const customBin = path.join(root, "custom-cli");
    const envBin = path.join(root, "env-cli");
    const cacheBin = getCachedBinaryPath(root, DEFAULT_CLI_VERSION, "darwin");

    fs.writeFileSync(customBin, "custom-bin-payload");
    fs.writeFileSync(envBin, "env-bin-payload");
    fs.mkdirSync(path.dirname(cacheBin), { recursive: true });
    fs.writeFileSync(cacheBin, "cache-bin-payload");

    const mgrCustom = new BinaryManager({
      dshHome: root,
      customBinaryPath: customBin,
      env: { MIAOTU_CLI_BIN: envBin },
      platform: "darwin",
      arch: "arm64",
    });
    expect(mgrCustom.syncExistingBinary()).toBe(customBin);
    expect(mgrCustom.getStatus().source).toBe("custom");
    expect(mgrCustom.getStatus().sha256).toHaveLength(64);

    const firstHash = mgrCustom.getStatus().sha256;
    expect(mgrCustom.syncExistingBinary()).toBe(customBin);
    expect(mgrCustom.getStatus().sha256).toBe(firstHash);
    fs.writeFileSync(customBin, "replacement-binary");
    mgrCustom.syncExistingBinary();
    expect(mgrCustom.getStatus().sha256).toBe(
      createHash("sha256").update("replacement-binary").digest("hex"),
    );

    const mgrEnv = new BinaryManager({
      dshHome: root,
      env: { MIAOTU_CLI_BIN: envBin },
      platform: "darwin",
      arch: "arm64",
    });
    expect(mgrEnv.syncExistingBinary()).toBe(envBin);
    expect(mgrEnv.getStatus().source).toBe("env");

    const mgrCache = new BinaryManager({
      dshHome: root,
      env: {},
      platform: "darwin",
      arch: "arm64",
    });
    expect(mgrCache.syncExistingBinary()).toBe(cacheBin);
    expect(mgrCache.getStatus().source).toBe("cache");
  });

  it("falls back from primary China mirror to GitHub mirror and verifies SHA-256", async () => {
    const root = makeTempDir();
    const payload = new TextEncoder().encode("#!/bin/sh\necho ok\n");
    const expectedHash = createHash("sha256").update(payload).digest("hex");
    const assetName = mapPlatformAssetName("darwin", "arm64");
    const sums = `${expectedHash}  ${assetName}\n`;
    const requestedUrls: string[] = [];
    const seenStates: BinaryStatus["state"][] = [];

    const fetchMock: FetchLike = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      if (url.startsWith(PRIMARY_RELEASE_BASE_URL)) {
        return new Response("mirror unavailable", { status: 503 });
      }
      if (url.endsWith("SHA256SUMS.txt")) {
        return new Response(sums, { status: 200 });
      }
      if (url.endsWith(assetName)) {
        return createStreamResponse(payload, 200);
      }
      return new Response("not found", { status: 404 });
    };

    const mgr = new BinaryManager({
      dshHome: root,
      version: "1.0.1",
      platform: "darwin",
      arch: "arm64",
      env: {},
      fetchImpl: fetchMock,
      onStatusChange: (s) => seenStates.push(s.state),
    });

    const resolved = await mgr.ensureBinary();
    expect(resolved).toBe(getCachedBinaryPath(root, "1.0.1", "darwin"));
    expect(fs.existsSync(resolved)).toBe(true);
    expect(requestedUrls[0]).toContain(PRIMARY_RELEASE_BASE_URL);
    expect(
      requestedUrls.some((u) => u.startsWith(FALLBACK_RELEASE_BASE_URL)),
    ).toBe(true);
    expect(seenStates).toContain("downloading");
    expect(seenStates).toContain("verifying");
    expect(mgr.getStatus().state).toBe("ready");
    expect(mgr.getStatus().source).toBe("download");
    expect(mgr.getStatus().sha256).toBe(expectedHash);
    expect(mgr.getStatus().percent).toBe(100);
  });

  it("fails closed on SHA-256 checksum mismatch and leaves no cached binary", async () => {
    const root = makeTempDir();
    const payload = new TextEncoder().encode("tampered-binary");
    const wrongHash = "f".repeat(64);
    const assetName = mapPlatformAssetName("linux", "x64");

    const fetchMock: FetchLike = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("SHA256SUMS.txt")) {
        return new Response(`${wrongHash}  ${assetName}\n`, { status: 200 });
      }
      return createStreamResponse(payload, 200);
    };

    const mgr = new BinaryManager({
      dshHome: root,
      releaseBaseUrl: "https://mirror.example.com/cli",
      version: "1.0.1",
      platform: "linux",
      arch: "x64",
      env: {},
      fetchImpl: fetchMock,
    });

    await expect(mgr.ensureBinary()).rejects.toMatchObject({
      code: "BINARY_CHECKSUM_MISMATCH",
    });
    expect(fs.existsSync(getCachedBinaryPath(root, "1.0.1", "linux"))).toBe(
      false,
    );
    expect(mgr.getStatus().state).toBe("error");
    expect(parseSha256Sums(`${wrongHash}  *${assetName}`).get(assetName)).toBe(
      wrongHash,
    );
  });
});
