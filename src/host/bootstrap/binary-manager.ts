import type { BinaryStatus } from "../../shared/types.ts";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import {
  createAbortError,
  DEFAULT_CLI_VERSION,
  FALLBACK_RELEASE_BASE_URL,
  MiaotuPluginError,
  PRIMARY_RELEASE_BASE_URL,
  throwIfAborted,
} from "../../shared/types.ts";
import {
  computeFileSha256,
  getCachedBinaryPath,
  isUsableBinaryFile,
  mapPlatformAssetName,
  normalizeMirrorUrl,
  parseSha256Sums,
  resolveDshHome,
} from "./binary-helpers.ts";

export {
  getCachedBinaryPath,
  mapPlatformAssetName,
  parseSha256Sums,
  resolveDshHome,
};

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface BinaryManagerOptions {
  dshHome?: string;
  customBinaryPath?: string;
  version?: string;
  releaseBaseUrl?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: FetchLike;
  onStatusChange?: (status: BinaryStatus) => void;
}

export class BinaryManager {
  private readonly dshHome: string;
  private readonly version: string;
  private readonly platform: NodeJS.Platform;
  private readonly arch: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly fetchImpl: FetchLike;
  private readonly onStatusChange?: (status: BinaryStatus) => void;
  private customBinaryPath: string;
  private releaseBaseUrl: string;
  private readonly idleStatus: BinaryStatus;
  private status: BinaryStatus;
  private binaryIdentity?: string;
  private inflight?: {
    promise: Promise<string>;
    controller: AbortController;
    waiters: number;
  };

  constructor(options: BinaryManagerOptions = {}) {
    this.dshHome = resolveDshHome(options.dshHome, options.env);
    this.customBinaryPath = options.customBinaryPath?.trim() ?? "";
    this.releaseBaseUrl = options.releaseBaseUrl?.trim() ?? "";
    this.version = options.version?.trim() || DEFAULT_CLI_VERSION;
    this.platform = options.platform ?? process.platform;
    this.arch = options.arch ?? process.arch;
    this.env = options.env ?? process.env;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.onStatusChange = options.onStatusChange;
    this.idleStatus = {
      state: "idle",
      binaryPath: null,
      version: this.version,
      source: null,
      sha256: null,
      downloadedBytes: 0,
      totalBytes: null,
      percent: null,
      error: null,
    };
    this.status = this.idleStatus;
  }

  getStatus(): BinaryStatus {
    return { ...this.status };
  }

  setCustomBinaryPath(customPath: string): void {
    this.customBinaryPath = customPath.trim();
  }

  setReleaseBaseUrl(url: string): void {
    this.releaseBaseUrl = url.trim();
  }

  private updateStatus(patch: Partial<BinaryStatus>): void {
    this.status = { ...this.status, ...patch };
    this.onStatusChange?.({ ...this.status });
  }

  private setErrorStatus(error: string) {
    this.updateStatus({
      state: "error",
      binaryPath: null,
      source: null,
      sha256: null,
      percent: null,
      error,
    });
  }

  private resolveMirrorBases(): string[] {
    if (this.releaseBaseUrl.length > 0) {
      return [normalizeMirrorUrl(this.releaseBaseUrl, this.version)];
    }
    return [
      normalizeMirrorUrl(PRIMARY_RELEASE_BASE_URL, this.version),
      normalizeMirrorUrl(FALLBACK_RELEASE_BASE_URL, this.version),
    ];
  }

  private markReady(
    resolved: string,
    source: "custom" | "env" | "cache",
  ): string {
    const stat = fs.statSync(resolved, { bigint: true });
    const identity = [
      resolved,
      stat.dev,
      stat.ino,
      stat.size,
      stat.mtimeNs,
      stat.ctimeNs,
    ].join("\0");
    const sha256 =
      identity === this.binaryIdentity &&
      this.status.binaryPath === resolved &&
      this.status.sha256
        ? this.status.sha256
        : computeFileSha256(resolved);
    this.binaryIdentity = identity;
    this.updateStatus({
      state: "ready",
      binaryPath: resolved,
      source,
      sha256,
      downloadedBytes: 0,
      totalBytes: null,
      percent: 100,
      error: null,
    });
    return resolved;
  }

  syncExistingBinary(): string | null {
    this.updateStatus({ state: "checking", error: null });

    if (this.customBinaryPath.length > 0) {
      const resolved = path.resolve(this.customBinaryPath);
      if (isUsableBinaryFile(resolved)) {
        return this.markReady(resolved, "custom");
      }
      this.setErrorStatus(
        `Configured custom binary path is not readable: ${resolved}`,
      );
      return null;
    }

    const envPath = this.env.MIAOTU_CLI_BIN?.trim();
    if (envPath) {
      const resolved = path.resolve(envPath);
      if (isUsableBinaryFile(resolved)) {
        return this.markReady(resolved, "env");
      }
    }

    const cached = getCachedBinaryPath(
      this.dshHome,
      this.version,
      this.platform,
    );
    if (isUsableBinaryFile(cached)) {
      return this.markReady(cached, "cache");
    }

    this.updateStatus(this.idleStatus);
    return null;
  }

  async ensureBinary(signal?: AbortSignal): Promise<string> {
    if (this.inflight?.controller.signal.aborted)
      await this.inflight.promise.catch(() => undefined);
    throwIfAborted(signal);
    if (!this.inflight || this.customBinaryPath) {
      const existing = this.syncExistingBinary();
      if (existing) return existing;
      if (this.customBinaryPath) {
        throw new MiaotuPluginError(
          "CLI_NOT_FOUND",
          this.status.error ??
            "Configured custom miaotu-cli binary is missing.",
        );
      }
      const controller = new AbortController();
      this.inflight = {
        controller,
        waiters: 0,
        promise: this.downloadWithMirrors(controller.signal).finally(() => {
          this.inflight = undefined;
        }),
      };
    }
    const download = this.inflight;
    download.waiters += 1;
    if (!signal) return download.promise;
    return new Promise<string>((resolve, reject) => {
      const abort = () => {
        download.waiters -= 1;
        if (!download.waiters) download.controller.abort();
        else reject(createAbortError(signal.reason));
      };
      signal.addEventListener("abort", abort, { once: true });
      download.promise
        .then(resolve, reject)
        .finally(() => signal.removeEventListener("abort", abort));
    });
  }

  private async downloadWithMirrors(signal?: AbortSignal): Promise<string> {
    const assetName = mapPlatformAssetName(this.platform, this.arch);
    const errors: string[] = [];

    for (const mirrorBase of this.resolveMirrorBases()) {
      try {
        return await this.downloadFromMirror(mirrorBase, assetName, signal);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          this.updateStatus(this.idleStatus);
          throw err;
        }
        if (
          err instanceof MiaotuPluginError &&
          err.code === "BINARY_CHECKSUM_MISMATCH"
        ) {
          throw err;
        }
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${mirrorBase}: ${msg}`);
      }
    }

    const summary = `Failed to download ${assetName} from all mirrors (${errors.join("; ")})`;
    this.setErrorStatus(summary);
    throw new MiaotuPluginError("BINARY_DOWNLOAD_FAILED", summary);
  }

  private async downloadFromMirror(
    mirrorBase: string,
    assetName: string,
    signal?: AbortSignal,
  ): Promise<string> {
    this.updateStatus({
      state: "checking",
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
      error: null,
    });

    const sumsUrl = `${mirrorBase}SHA256SUMS.txt`;
    const sumsRes = await this.fetchImpl(sumsUrl, { signal });
    if (!sumsRes.ok) {
      throw new MiaotuPluginError(
        "BINARY_DOWNLOAD_FAILED",
        `Checksum manifest HTTP ${sumsRes.status} at ${sumsUrl}`,
      );
    }
    const expectedHash = parseSha256Sums(await sumsRes.text()).get(assetName);
    if (!expectedHash) {
      throw new MiaotuPluginError(
        "BINARY_DOWNLOAD_FAILED",
        `Missing SHA-256 entry for ${assetName} in ${sumsUrl}`,
      );
    }

    const binRes = await this.fetchImpl(`${mirrorBase}${assetName}`, {
      signal,
    });
    if (!binRes.ok) {
      throw new MiaotuPluginError(
        "BINARY_DOWNLOAD_FAILED",
        `Binary download HTTP ${binRes.status}`,
      );
    }

    const lenHeader = binRes.headers.get("content-length");
    const totalBytes =
      lenHeader && /^\d+$/.test(lenHeader)
        ? Number.parseInt(lenHeader, 10)
        : null;

    this.updateStatus({
      state: "downloading",
      downloadedBytes: 0,
      totalBytes,
      percent: totalBytes ? 0 : null,
      error: null,
    });

    const targetPath = getCachedBinaryPath(
      this.dshHome,
      this.version,
      this.platform,
    );
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const tempPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;

    try {
      const fullBuffer = await this.streamResponse(binRes, totalBytes);
      fs.writeFileSync(tempPath, fullBuffer);

      this.updateStatus({
        state: "verifying",
        downloadedBytes: fullBuffer.byteLength,
        totalBytes: totalBytes ?? fullBuffer.byteLength,
        percent: 100,
      });

      const actualHash = createHash("sha256").update(fullBuffer).digest("hex");
      if (actualHash !== expectedHash) {
        fs.rmSync(tempPath, { force: true });
        const msg = `SHA-256 mismatch for ${assetName}: expected ${expectedHash}, got ${actualHash}`;
        this.setErrorStatus(msg);
        throw new MiaotuPluginError("BINARY_CHECKSUM_MISMATCH", msg);
      }

      if (this.platform !== "win32") fs.chmodSync(tempPath, 0o755);
      fs.renameSync(tempPath, targetPath);

      this.updateStatus({
        state: "ready",
        binaryPath: targetPath,
        source: "download",
        sha256: actualHash,
        downloadedBytes: fullBuffer.byteLength,
        totalBytes: fullBuffer.byteLength,
        percent: 100,
        error: null,
      });
      return targetPath;
    } catch (err) {
      fs.rmSync(tempPath, { force: true });
      throw err;
    }
  }

  private async streamResponse(
    res: Response,
    totalBytes: number | null,
  ): Promise<Buffer> {
    if (!res.body) {
      return Buffer.from(await res.arrayBuffer());
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let downloadedBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        downloadedBytes += value.byteLength;
        const percent =
          totalBytes && totalBytes > 0
            ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
            : null;
        this.updateStatus({
          state: "downloading",
          downloadedBytes,
          totalBytes,
          percent,
        });
      }
    }
    return Buffer.concat(chunks);
  }
}
