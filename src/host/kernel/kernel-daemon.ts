import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { CliBaseEnvelope } from "../../shared/cli-types.ts";
import type { CliRunner } from "./cli-runner.ts";
import type { SessionReply } from "./frame-protocol.ts";
import { spawn } from "node:child_process";
import {
  createAbortError,
  MiaotuPluginError,
  throwIfAborted,
} from "../../shared/types.ts";
import { parseCliOutput } from "./cli-runner.ts";
import { FrameReader } from "./frame-protocol.ts";

export const MAX_BINARY_FRAME_BYTES = 256 * 1024 * 1024;
const JOB_TIMEOUT_MS = 120000;
const IDLE_STOP_MS = 85000;

export type KernelPriority = "realtime" | "foreground" | "background";

const PRIORITY_RANK: Record<KernelPriority, number> = {
  realtime: 0,
  foreground: 1,
  background: 2,
};

export interface KernelCapabilities {
  serve: boolean;
  serveProtocol: number;
  vector: number;
}

interface QueuedKernelJob {
  id: number;
  priority: KernelPriority;
  seq: number;
  line: string;
  signal: AbortSignal;
  resolve: (reply: SessionReply) => void;
  reject: (error: Error) => void;
  retried: boolean;
  abandoned: boolean;
}

export class KernelDaemon {
  private disposed = false;
  private child?: ChildProcessWithoutNullStreams;
  private queue: QueuedKernelJob[] = [];
  private active?: QueuedKernelJob;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly frames: FrameReader;
  private nextReqId = 0;
  private nextSeq = 0;
  restarts = 0;

  constructor(
    private readonly binary: string,
    private readonly cli: CliRunner,
    readonly capabilities: KernelCapabilities,
  ) {
    this.frames = new FrameReader(cli.maxOutputBytes, MAX_BINARY_FRAME_BYTES);
  }

  async request<T extends CliBaseEnvelope>(
    input: Record<string, unknown>,
    signal: AbortSignal,
    priority: KernelPriority = "foreground",
  ): Promise<T> {
    const reply = await this.exchange(input, signal, priority);
    return parseCliOutput<T>(reply.line);
  }

  async requestBinary<T extends CliBaseEnvelope>(
    input: Record<string, unknown>,
    signal: AbortSignal,
    priority: KernelPriority = "foreground",
  ): Promise<{ header: T; binary: Buffer }> {
    const reply = await this.exchange(input, signal, priority);
    const header = parseCliOutput<T>(reply.line);
    if (!reply.binary) {
      throw new MiaotuPluginError("CLI_ERROR", "Missing kernel binary frame.");
    }
    return { header, binary: reply.binary };
  }

  private enqueue(job: QueuedKernelJob): void {
    const rank = PRIORITY_RANK[job.priority];
    let insertAt = this.queue.length;
    for (let i = 0; i < this.queue.length; i += 1) {
      const existing = this.queue[i]!;
      if (PRIORITY_RANK[existing.priority] > rank) {
        insertAt = i;
        break;
      }
    }
    this.queue.splice(insertAt, 0, job);
  }

  private exchange(
    input: Record<string, unknown>,
    signal: AbortSignal,
    priority: KernelPriority,
  ): Promise<SessionReply> {
    if (this.disposed) throw createAbortError("Plugin disposed");
    throwIfAborted(signal);
    return new Promise<SessionReply>((resolve, reject) => {
      this.nextReqId += 1;
      this.nextSeq += 1;
      const reqId = this.nextReqId;
      const payload =
        this.capabilities.serveProtocol >= 2
          ? { id: reqId, ...input }
          : { ...input };
      const job: QueuedKernelJob = {
        id: reqId,
        priority,
        seq: this.nextSeq,
        line: `${JSON.stringify(payload)}\n`,
        retried: false,
        abandoned: false,
        signal,
        resolve,
        reject,
      };
      const cancel = () => {
        job.abandoned = true;
        this.queue = this.queue.filter((entry) => entry !== job);
        reject(createAbortError(signal.reason));
        if (this.active === job) this.watchAbandoned(job);
      };
      job.resolve = (reply) => {
        signal.removeEventListener("abort", cancel);
        resolve(reply);
      };
      job.reject = (err) => {
        signal.removeEventListener("abort", cancel);
        reject(err);
      };
      this.enqueue(job);
      signal.addEventListener("abort", cancel, { once: true });
      this.pump();
    });
  }

  private watchAbandoned(job: QueuedKernelJob): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.active !== job) return;
      this.restarts += 1;
      this.stopChild();
      this.finishActive();
    }, this.cli.abandonedReplyMs);
    this.timer.unref?.();
  }

  private launch(): ChildProcessWithoutNullStreams {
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
      this.stopChild();
      const job = this.active;
      if (job && !job.abandoned && !job.retried) {
        job.retried = true;
        this.queue.unshift(job);
      } else {
        job?.reject(
          new MiaotuPluginError("CLI_ERROR", "CAD kernel daemon exited."),
        );
      }
      this.finishActive();
    };
    child.on("error", disconnected);
    child.stdin.on("error", disconnected);
    child.stdout.on("error", disconnected);
    child.once("close", disconnected);
    child.stdout.on("data", (chunk: Buffer) => {
      if (child !== this.child) return;
      while (true) {
        const job = this.active;
        if (!job) return;
        let reply: SessionReply | undefined;
        try {
          reply = this.frames.push(chunk);
          chunk = Buffer.alloc(0);
        } catch (err) {
          job.reject(err instanceof Error ? err : new Error(String(err)));
          this.stopChild();
          this.finishActive();
          return;
        }
        if (!reply) return;
        if (
          this.capabilities.serveProtocol >= 2 &&
          reply.id !== undefined &&
          reply.id !== job.id
        ) {
          job.reject(
            new MiaotuPluginError(
              "CLI_ERROR",
              `Kernel response ID mismatch (expected ${String(job.id)}, got ${String(reply.id)}).`,
            ),
          );
          this.stopChild();
          this.finishActive();
          return;
        }
        if (!job.abandoned) {
          job.resolve(reply);
        }
        this.active = undefined;
        this.pump();
        if (chunk.byteLength === 0) break;
      }
    });
    return child;
  }

  private finishActive(): void {
    this.frames.reset();
    this.active = undefined;
    this.pump();
  }

  private pump(): void {
    if (this.disposed || this.active) return;
    clearTimeout(this.timer);
    const job = this.queue.shift();
    if (!job) {
      if (this.child) {
        this.timer = setTimeout(() => this.stopChild(), IDLE_STOP_MS);
        this.timer.unref?.();
      }
      return;
    }
    this.active = job;
    const child = this.child ?? this.launch();
    this.timer = setTimeout(() => {
      job.reject(
        new MiaotuPluginError("CLI_ERROR", "CAD kernel request timed out."),
      );
      this.restarts += 1;
      this.stopChild();
      this.finishActive();
    }, JOB_TIMEOUT_MS);
    this.timer.unref?.();
    child.stdin.write(job.line);
  }

  private stopChild(): void {
    clearTimeout(this.timer);
    const child = this.child;
    this.child = undefined;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    child.stdin.end();
    if (this.active) child.kill("SIGTERM");
    const timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
      }
    }, this.cli.killGraceMs);
    timer.unref?.();
    child.once("close", () => clearTimeout(timer));
  }

  dispose(): void {
    this.disposed = true;
    this.stopChild();
    const err = createAbortError("Plugin disposed");
    this.active?.reject(err);
    this.active = undefined;
    for (const job of this.queue.splice(0)) job.reject(err);
  }
}
