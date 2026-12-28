import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { CliBaseEnvelope, CliVersionResult } from "../shared/cli-types.ts";
import type { CliRunner } from "./cli-runner.ts";
import { spawn } from "node:child_process";
import { MiaotuPluginError } from "../shared/types.ts";
import { parseCliOutput } from "./cli-runner.ts";

interface Job {
  line: string;
  signal: AbortSignal;
  resolve: (line: string) => void;
  reject: (error: Error) => void;
  retried: boolean;
  inline: boolean;
}

class RenderSession {
  private child?: ChildProcessWithoutNullStreams;
  private queue: Job[] = [];
  private active?: Job;
  private timer?: ReturnType<typeof setTimeout>;
  private chunks: Buffer[] = [];
  private size = 0;

  constructor(
    private binary: string,
    private cli: CliRunner,
  ) {}

  async request<T extends CliBaseEnvelope>(
    input: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<T> {
    signal.throwIfAborted();
    let cancel: () => void;
    const line = await new Promise<string>((resolve, reject) => {
      const job: Job = {
        line: `${JSON.stringify(input)}\n`,
        retried: false,
        inline: input.inline_base64 === true,
        signal,
        resolve: (line) => {
          signal.removeEventListener("abort", cancel);
          resolve(line);
        },
        reject: (err) => {
          signal.removeEventListener("abort", cancel);
          reject(err);
        },
      };
      cancel = () => {
        this.queue = this.queue.filter((entry) => entry !== job);
        job.reject(signal.reason);
        if (this.active !== job) return;
        const restart = () => {
          if (this.active !== job) return;
          this.stop();
          this.finish();
        };
        if (!job.inline) {
          restart();
        } else {
          clearTimeout(this.timer);
          this.timer = setTimeout(restart, this.cli.killGraceMs);
          this.timer.unref?.();
        }
      };
      this.queue.push(job);
      signal.addEventListener("abort", cancel, { once: true });
      this.pump();
    });
    signal.throwIfAborted();
    return parseCliOutput<T>(line);
  }

  private launch() {
    const child = spawn(this.binary, ["serve"], {
      shell: false,
      env: this.cli.env,
      stdio: "pipe",
    });
    this.child = child;
    child.stderr.resume();
    const disconnected = () => {
      if (this.child !== child) return;
      this.stop();
      const job = this.active;
      if (job && !job.signal.aborted && !job.retried) {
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
      if (child !== this.child || !this.active) return;
      this.size += chunk.length;
      if (this.size > this.cli.maxOutputBytes) {
        this.active.reject(
          new MiaotuPluginError(
            "CLI_OUTPUT_TOO_LARGE",
            "Render response exceeds the output limit.",
          ),
        );
        this.stop();
        this.finish();
        return;
      }
      this.chunks.push(chunk);
      if (!chunk.includes(10)) return;
      this.active.resolve(Buffer.concat(this.chunks).toString("utf8"));
      this.finish();
    });
    return child;
  }

  private finish() {
    this.chunks = [];
    this.size = 0;
    this.active = undefined;
    this.pump();
  }

  private pump() {
    if (this.active) return;
    clearTimeout(this.timer);
    const job = this.queue.shift();
    if (!job) {
      if (this.child) {
        this.timer = setTimeout(() => this.stop(), 85000);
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
      this.stop();
      this.finish();
    }, 120000);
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
    this.stop();
    const err = new DOMException("Plugin disposed", "AbortError");
    this.active?.reject(err);
    this.active = undefined;
    for (const job of this.queue.splice(0)) job.reject(err);
  }
}

export class RenderSessionPool {
  private readonly probes = new Map<string, Promise<boolean>>();
  private readonly sessions = new Map<string, RenderSession>();
  private readonly lifetime = new AbortController();

  constructor(private cli: CliRunner) {}

  async acquire(signal: AbortSignal) {
    this.lifetime.signal.throwIfAborted();
    signal.throwIfAborted();
    if (this.cli.env.MIAOTU_CLI_DISABLE_SERVE === "1") return;
    const binaryPath = await this.cli.resolveBinary(signal);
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
          (result) => result.serve === true,
          () => false,
        );
      this.probes.set(binaryPath, probe);
    }
    const supportsServe = await probe;
    this.lifetime.signal.throwIfAborted();
    signal.throwIfAborted();
    if (!supportsServe) return;
    let session = this.sessions.get(binaryPath);
    if (!session) {
      session = new RenderSession(binaryPath, this.cli);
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
