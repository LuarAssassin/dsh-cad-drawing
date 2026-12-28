import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { CliBaseEnvelope, CliVersionResult } from "../shared/cli-types.ts";
import type { CliRunner } from "./cli-runner.ts";
import type { SessionReply } from "./session-frame.ts";
import { spawn } from "node:child_process";
import { MiaotuPluginError } from "../shared/types.ts";
import { parseCliOutput } from "./cli-runner.ts";
import { FrameReader } from "./session-frame.ts";

export const MAX_BINARY_FRAME_BYTES = 256 * 1024 * 1024;
const JOB_TIMEOUT_MS = 120000;
const IDLE_STOP_MS = 85000;

interface Job {
  line: string;
  signal: AbortSignal;
  resolve: (reply: SessionReply) => void;
  reject: (error: Error) => void;
  retried: boolean;
  abandoned: boolean;
}

export interface SessionCapabilities {
  serve: boolean;
  vector: number;
}

export class RenderSession {
  private disposed = false;
  private child?: ChildProcessWithoutNullStreams;
  private queue: Job[] = [];
  private active?: Job;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly frames: FrameReader;
  restarts = 0;

  constructor(
    private binary: string,
    private cli: CliRunner,
    readonly capabilities: SessionCapabilities,
  ) {
    this.frames = new FrameReader(cli.maxOutputBytes, MAX_BINARY_FRAME_BYTES);
  }

  async request<T extends CliBaseEnvelope>(
    input: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<T> {
    const reply = await this.exchange(input, signal);
    return parseCliOutput<T>(reply.line);
  }

  async requestBinary<T extends CliBaseEnvelope>(
    input: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<{ header: T; binary: Buffer }> {
    const reply = await this.exchange(input, signal);
    const header = parseCliOutput<T>(reply.line);
    if (!reply.binary)
      throw new MiaotuPluginError("CLI_ERROR", "Missing binary frame.");
    return { header, binary: reply.binary };
  }

  private exchange(
    input: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<SessionReply> {
    if (this.disposed) throw new DOMException("Plugin disposed", "AbortError");
    signal.throwIfAborted();
    return new Promise<SessionReply>((resolve, reject) => {
      const job: Job = {
        line: `${JSON.stringify(input)}\n`,
        retried: false,
        abandoned: false,
        signal,
        resolve,
        reject,
      };
      const cancel = () => {
        job.abandoned = true;
        this.queue = this.queue.filter((entry) => entry !== job);
        reject(signal.reason);
        if (this.active === job) this.watch(job);
      };
      job.resolve = (reply) => {
        signal.removeEventListener("abort", cancel);
        resolve(reply);
      };
      job.reject = (err) => {
        signal.removeEventListener("abort", cancel);
        reject(err);
      };
      this.queue.push(job);
      signal.addEventListener("abort", cancel, { once: true });
      this.pump();
    });
  }

  private watch(job: Job) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.active !== job) return;
      this.restarts += 1;
      this.stop();
      this.finish();
    }, this.cli.abandonedReplyMs);
    this.timer.unref?.();
  }

  private launch() {
    const child = spawn(this.binary, ["serve"], {
      shell: false,
      env: this.cli.env,
      stdio: "pipe",
    });
    this.child = child;
    this.frames.reset();
    child.stderr.resume();
    const disconnected = () => {
      if (this.child !== child) return;
      this.stop();
      const job = this.active;
      if (job && !job.abandoned && !job.retried) {
        job.retried = true;
        this.queue.unshift(job);
      } else {
        job?.reject(
          new MiaotuPluginError("CLI_ERROR", "Render session exited."),
        );
      }
      this.finish();
    };
    child.on("error", disconnected);
    child.stdin.on("error", disconnected);
    child.stdout.on("error", disconnected);
    child.once("close", disconnected);
    child.stdout.on("data", (chunk: Buffer) => {
      const job = this.active;
      if (child !== this.child || !job) return;
      let reply: SessionReply | undefined;
      try {
        reply = this.frames.push(chunk);
      } catch (err) {
        job.reject(err instanceof Error ? err : new Error(String(err)));
        this.stop();
        this.finish();
        return;
      }
      if (!reply) return;
      job.resolve(reply);
      this.finish();
    });
    return child;
  }

  private finish() {
    this.frames.reset();
    this.active = undefined;
    this.pump();
  }

  private pump() {
    if (this.disposed || this.active) return;
    clearTimeout(this.timer);
    const job = this.queue.shift();
    if (!job) {
      if (this.child) {
        this.timer = setTimeout(() => this.stop(), IDLE_STOP_MS);
        this.timer.unref?.();
      }
      return;
    }
    this.active = job;
    const child = this.child ?? this.launch();
    this.timer = setTimeout(() => {
      job.reject(
        new MiaotuPluginError("CLI_ERROR", "Render session timed out."),
      );
      this.restarts += 1;
      this.stop();
      this.finish();
    }, JOB_TIMEOUT_MS);
    this.timer.unref?.();
    child.stdin.write(job.line);
  }

  private stop() {
    clearTimeout(this.timer);
    const child = this.child;
    this.child = undefined;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    child.stdin.end();
    if (this.active) child.kill("SIGTERM");
    const timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
    }, this.cli.killGraceMs);
    timer.unref?.();
    child.once("close", () => clearTimeout(timer));
  }

  dispose() {
    this.disposed = true;
    this.stop();
    const err = new DOMException("Plugin disposed", "AbortError");
    this.active?.reject(err);
    this.active = undefined;
    for (const job of this.queue.splice(0)) job.reject(err);
  }
}

export class RenderSessionPool {
  private readonly probes = new Map<string, Promise<SessionCapabilities>>();
  private readonly sessions = new Map<string, RenderSession>();
  private readonly lifetime = new AbortController();

  constructor(private cli: CliRunner) {}

  async acquire(signal: AbortSignal) {
    this.lifetime.signal.throwIfAborted();
    signal.throwIfAborted();
    if (this.cli.env.MIAOTU_CLI_DISABLE_SERVE === "1") return;
    const binaryPath = await this.cli.resolveBinary(signal);
    this.lifetime.signal.throwIfAborted();
    signal.throwIfAborted();
    let probe = this.probes.get(binaryPath);
    if (!probe) {
      probe = this.cli
        .runJson<CliVersionResult>(["version"], {
          binaryPath,
          includeFontDirs: false,
          signal: AbortSignal.any([
            this.lifetime.signal,
            AbortSignal.timeout(5000),
          ]),
        })
        .then(
          (result) => ({
            serve: result.serve === true,
            vector:
              typeof result.vector === "number" && result.serve === true
                ? result.vector
                : 0,
          }),
          (err) => {
            if (
              this.lifetime.signal.aborted ||
              (err instanceof Error &&
                (err.name === "AbortError" || err.name === "TimeoutError"))
            ) {
              this.probes.delete(binaryPath);
            }
            return { serve: false, vector: 0 };
          },
        );
      this.probes.set(binaryPath, probe);
    }
    const capabilities = await probe;
    this.lifetime.signal.throwIfAborted();
    signal.throwIfAborted();
    if (!capabilities.serve) return;
    let session = this.sessions.get(binaryPath);
    if (!session) {
      session = new RenderSession(binaryPath, this.cli, capabilities);
      this.sessions.set(binaryPath, session);
    }
    return session;
  }

  dispose() {
    this.lifetime.abort();
    for (const session of this.sessions.values()) session.dispose();
    this.sessions.clear();
    this.probes.clear();
  }
}
