import type {
  CliBaseEnvelope,
  CliErrorEnvelope,
} from "../../shared/cli-types.ts";
import type { MiaotuErrorCode } from "../../shared/types.ts";
import { spawn } from "node:child_process";
import { MiaotuPluginError } from "../../shared/types.ts";

export const DEFAULT_MAX_STDOUT_BYTES = 18 * 1024 * 1024;
export const DEFAULT_KILL_GRACE_MS = 300;
export const DEFAULT_ABANDONED_REPLY_MS = 20000;

export interface CliRunnerOptions {
  resolveBinary: (signal?: AbortSignal) => Promise<string>;
  getFontDirs: () => readonly string[];
  maxOutputBytes?: number;
  killGraceMs?: number;
  abandonedReplyMs?: number;
  env?: NodeJS.ProcessEnv;
}

export interface CliExecOptions {
  signal?: AbortSignal;
  includeFontDirs?: boolean;
  cwd?: string;
  binaryPath?: string;
}

export function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error && reason.name === "AbortError") {
    return reason;
  }
  const message =
    typeof reason === "string" && reason.length > 0
      ? reason
      : "Operation aborted";
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

export function mapExitCodeToErrorCode(
  exitCode: number | null,
  rawCode?: string,
): MiaotuErrorCode {
  if (
    rawCode === "INVALID_ARGS" ||
    rawCode === "INVALID_ARGUMENT" ||
    rawCode === "INVALID_REQUEST" ||
    rawCode === "INVALID_REGEX" ||
    rawCode === "INVALID_LAYOUT" ||
    rawCode === "INVALID_RECORDS" ||
    rawCode === "SHEET_NOT_FOUND" ||
    rawCode === "HANDLE_NOT_FOUND" ||
    exitCode === 2
  ) {
    return "INVALID_ARGS";
  }
  if (
    rawCode === "FILE_NOT_FOUND" ||
    rawCode === "FILE_UNREADABLE" ||
    exitCode === 3
  ) {
    return "FILE_NOT_FOUND";
  }
  if (
    rawCode === "CORRUPT_DRAWING" ||
    rawCode === "UNSUPPORTED_FORMAT" ||
    exitCode === 4
  ) {
    return "CORRUPT_DRAWING";
  }
  if (rawCode === "GPU_UNAVAILABLE" || exitCode === 5) return "GPU_UNAVAILABLE";
  return "CLI_ERROR";
}

function isCliErrorEnvelope(value: unknown): value is CliErrorEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    "ok" in value &&
    value.ok === false &&
    "message" in value &&
    typeof value.message === "string"
  );
}

function isOkEnvelope(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "ok" in value &&
    value.ok === true
  );
}

export class CliRunner {
  readonly resolveBinary: (signal?: AbortSignal) => Promise<string>;
  readonly getFontDirs: () => readonly string[];
  readonly maxOutputBytes: number;
  readonly killGraceMs: number;
  readonly abandonedReplyMs: number;
  readonly env: NodeJS.ProcessEnv;

  constructor(options: CliRunnerOptions) {
    this.resolveBinary = options.resolveBinary;
    this.getFontDirs = options.getFontDirs;
    this.maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_STDOUT_BYTES;
    this.killGraceMs = options.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
    this.abandonedReplyMs =
      options.abandonedReplyMs ?? DEFAULT_ABANDONED_REPLY_MS;
    this.env = options.env ?? process.env;
  }

  cleanFontDirs(): string[] {
    const out: string[] = [];
    for (const dir of this.getFontDirs()) {
      const trimmed = dir.trim();
      if (trimmed.length > 0) out.push(trimmed);
    }
    return out;
  }

  async runJson<T extends CliBaseEnvelope>(
    args: readonly string[],
    options: CliExecOptions = {},
  ): Promise<T> {
    const { signal, includeFontDirs = true, cwd } = options;
    if (signal?.aborted) {
      throw createAbortError(signal.reason);
    }

    const binaryPath = options.binaryPath ?? (await this.resolveBinary(signal));
    if (signal?.aborted) {
      throw createAbortError(signal.reason);
    }

    const finalArgs = [...args];
    if (includeFontDirs) {
      for (const dir of this.cleanFontDirs()) {
        finalArgs.push("--font-dir", dir);
      }
    }

    const { stdout, stderr, exitCode } = await this.spawnAndCollect(
      binaryPath,
      finalArgs,
      cwd,
      signal,
    );

    return parseCliOutput<T>(stdout, stderr, exitCode);
  }

  private spawnAndCollect(
    binaryPath: string,
    args: readonly string[],
    cwd: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
    return new Promise((resolvePromise, rejectPromise) => {
      if (signal?.aborted) {
        rejectPromise(createAbortError(signal.reason));
        return;
      }

      const child = spawn(binaryPath, [...args], {
        shell: false,
        cwd,
        env: this.env,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let stdoutSize = 0;
      let stderrSize = 0;
      let settled = false;
      let aborted = false;
      let overflowed = false;
      let killTimer: ReturnType<typeof setTimeout> | null = null;

      const clearTimers = () => {
        if (killTimer !== null) {
          clearTimeout(killTimer);
          killTimer = null;
        }
      };

      const terminateChild = () => {
        if (child.killed || child.exitCode !== null) return;
        try {
          child.kill("SIGTERM");
        } catch {
          return;
        }
        killTimer = setTimeout(() => {
          if (child.exitCode === null) {
            try {
              child.kill("SIGKILL");
            } catch {}
          }
        }, this.killGraceMs);
        killTimer.unref?.();
      };

      const onAbort = () => {
        aborted = true;
        terminateChild();
      };

      signal?.addEventListener("abort", onAbort, { once: true });

      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimers();
        signal?.removeEventListener("abort", onAbort);
        rejectPromise(err);
      };

      const finishResolve = (exitCode: number | null) => {
        if (settled) return;
        settled = true;
        clearTimers();
        signal?.removeEventListener("abort", onAbort);
        if (aborted || signal?.aborted) {
          rejectPromise(createAbortError(signal?.reason));
          return;
        }
        if (overflowed) {
          rejectPromise(
            new MiaotuPluginError(
              "CLI_OUTPUT_TOO_LARGE",
              `miaotu-cli stdout exceeded limit of ${this.maxOutputBytes} bytes.`,
            ),
          );
          return;
        }
        resolvePromise({
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: Buffer.concat(stderrChunks).toString("utf8"),
          exitCode,
        });
      };

      child.stdout?.on("data", (chunk: Buffer) => {
        stdoutSize += chunk.byteLength;
        if (stdoutSize > this.maxOutputBytes) {
          overflowed = true;
          terminateChild();
          return;
        }
        stdoutChunks.push(chunk);
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        if (stderrSize < 65536) {
          stderrChunks.push(chunk);
          stderrSize += chunk.byteLength;
        }
      });

      child.on("error", (err) => {
        if (aborted || signal?.aborted) {
          finishReject(createAbortError(signal?.reason));
          return;
        }
        finishReject(
          new MiaotuPluginError(
            "CLI_NOT_FOUND",
            `Failed to spawn miaotu-cli (${binaryPath}): ${err.message}`,
          ),
        );
      });

      child.on("close", (code) => {
        finishResolve(code);
      });
    });
  }
}

export function parseCliOutput<T extends CliBaseEnvelope>(
  stdout: string,
  stderr = "",
  exitCode: number | null = 0,
): T {
  const trimmedOut = stdout.trim();
  let parsed: unknown;
  if (trimmedOut.length > 0) {
    try {
      parsed = JSON.parse(trimmedOut);
    } catch {
      if (exitCode !== 0) {
        const detail = stderr.trim() || trimmedOut.slice(0, 400);
        throw new MiaotuPluginError(
          mapExitCodeToErrorCode(exitCode),
          `miaotu-cli exited with code ${exitCode ?? "unknown"}: ${detail}`,
          exitCode ?? undefined,
        );
      }
      throw new MiaotuPluginError(
        "CLI_INVALID_JSON",
        `miaotu-cli returned invalid JSON output: ${trimmedOut.slice(0, 240)}`,
      );
    }
  }

  if (isCliErrorEnvelope(parsed)) {
    throw new MiaotuPluginError(
      mapExitCodeToErrorCode(exitCode, parsed.code),
      parsed.message,
      exitCode ?? undefined,
    );
  }

  if (exitCode !== 0) {
    const detail = stderr.trim() || `exit code ${exitCode ?? "unknown"}`;
    throw new MiaotuPluginError(
      mapExitCodeToErrorCode(exitCode),
      `miaotu-cli failed: ${detail}`,
      exitCode ?? undefined,
    );
  }

  if (!isOkEnvelope(parsed)) {
    throw new MiaotuPluginError(
      "CLI_INVALID_JSON",
      "miaotu-cli succeeded without an ok:true JSON envelope.",
    );
  }

  return parsed as T;
}
