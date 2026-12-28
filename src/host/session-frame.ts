import { MiaotuPluginError } from "../shared/types.ts";

export interface SessionReply {
  line: string;
  binary?: Buffer;
}

const HEADER_PROBE_BYTES = 4096;

function binaryLength(line: string): number {
  if (line.length > HEADER_PROBE_BYTES) return 0;
  try {
    const parsed: unknown = JSON.parse(line);
    if (typeof parsed !== "object" || parsed === null) return 0;
    const value: unknown = Reflect.get(parsed, "binary_length");
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0
      ? value
      : 0;
  } catch {
    return 0;
  }
}

export class FrameReader {
  private chunks: Buffer[] = [];
  private size = 0;
  private lineEnd = -1;
  private expected = -1;
  private line = "";

  constructor(
    private readonly maxLineBytes: number,
    private readonly maxBinaryBytes: number,
  ) {}

  reset() {
    this.chunks = [];
    this.size = 0;
    this.lineEnd = -1;
    this.expected = -1;
    this.line = "";
  }

  push(chunk: Buffer): SessionReply | undefined {
    this.chunks.push(chunk);
    this.size += chunk.length;
    if (this.expected < 0) {
      const newline = chunk.indexOf(10);
      const end = newline < 0 ? -1 : this.size - chunk.length + newline;
      if ((end < 0 ? this.size : end) > this.maxLineBytes) {
        throw new MiaotuPluginError(
          "CLI_OUTPUT_TOO_LARGE",
          "Render response exceeds the output limit.",
        );
      }
      if (end < 0) return undefined;
      const all = Buffer.concat(this.chunks, this.size);
      this.chunks = [all];
      this.line = all.subarray(0, end).toString("utf8");
      const length = binaryLength(this.line);
      if (length > this.maxBinaryBytes) {
        throw new MiaotuPluginError(
          "CLI_OUTPUT_TOO_LARGE",
          "Binary frame exceeds the transfer limit.",
        );
      }
      this.lineEnd = end;
      this.expected = end + 1 + length;
    }
    if (this.size < this.expected) return undefined;
    const all =
      this.chunks.length === 1 && this.chunks[0]
        ? this.chunks[0]
        : Buffer.concat(this.chunks, this.size);
    const reply: SessionReply = { line: this.line };
    if (this.expected > this.lineEnd + 1)
      reply.binary = all.subarray(this.lineEnd + 1, this.expected);
    this.reset();
    return reply;
  }
}
