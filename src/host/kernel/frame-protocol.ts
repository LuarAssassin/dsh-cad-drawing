import { MiaotuPluginError } from "../../shared/types.ts";

export interface SessionReply {
  line: string;
  id?: number | string;
  binary?: Buffer;
}

function inspectHeaderLine(line: string): {
  binaryLen: number;
  id?: number | string;
} {
  try {
    const parsed: unknown = JSON.parse(line);
    if (typeof parsed !== "object" || parsed === null) {
      return { binaryLen: 0 };
    }
    const rawLen: unknown = Reflect.get(parsed, "binary_length");
    const binaryLen =
      typeof rawLen === "number" && Number.isSafeInteger(rawLen) && rawLen > 0
        ? rawLen
        : 0;
    const rawId: unknown = Reflect.get(parsed, "id");
    const id =
      typeof rawId === "number" || typeof rawId === "string"
        ? rawId
        : undefined;
    return { binaryLen, ...(id !== undefined ? { id } : {}) };
  } catch {
    return { binaryLen: 0 };
  }
}

export class FrameReader {
  private headerBuf: Buffer = Buffer.alloc(0);
  private bodyChunks: Buffer[] = [];
  private bodyReceived = 0;
  private bodyExpected = -1;
  private line = "";
  private replyId: number | string | undefined = undefined;

  constructor(
    private readonly maxLineBytes: number,
    private readonly maxBinaryBytes: number,
  ) {}

  reset(): void {
    this.headerBuf = Buffer.alloc(0);
    this.bodyChunks = [];
    this.bodyReceived = 0;
    this.bodyExpected = -1;
    this.line = "";
    this.replyId = undefined;
  }

  push(chunk: Buffer): SessionReply | undefined {
    let incoming = chunk;
    if (this.bodyExpected < 0) {
      if (incoming.byteLength > 0) {
        this.headerBuf =
          this.headerBuf.byteLength === 0
            ? incoming
            : Buffer.concat([this.headerBuf, incoming]);
        incoming = Buffer.alloc(0);
      }
      const end = this.headerBuf.indexOf(10);
      if ((end < 0 ? this.headerBuf.byteLength : end) > this.maxLineBytes) {
        this.reset();
        throw new MiaotuPluginError(
          "CLI_OUTPUT_TOO_LARGE",
          "Kernel response header exceeds the output limit.",
        );
      }
      if (end < 0) return undefined;
      this.line = this.headerBuf.subarray(0, end).toString("utf8");
      const meta = inspectHeaderLine(this.line);
      if (meta.binaryLen > this.maxBinaryBytes) {
        this.reset();
        throw new MiaotuPluginError(
          "CLI_OUTPUT_TOO_LARGE",
          "Kernel binary frame exceeds the transfer limit.",
        );
      }
      this.bodyExpected = meta.binaryLen;
      this.replyId = meta.id;
      const tail = this.headerBuf.subarray(end + 1);
      this.headerBuf = Buffer.alloc(0);
      if (tail.byteLength > 0) {
        this.bodyChunks.push(tail);
        this.bodyReceived = tail.byteLength;
      }
    } else if (incoming.byteLength > 0) {
      this.bodyChunks.push(incoming);
      this.bodyReceived += incoming.byteLength;
    }

    if (this.bodyReceived < this.bodyExpected) return undefined;

    const reply: SessionReply = {
      line: this.line,
      ...(this.replyId !== undefined ? { id: this.replyId } : {}),
    };
    if (this.bodyExpected === 0) {
      if (this.bodyReceived > 0) {
        this.headerBuf = Buffer.from(
          this.bodyChunks.length === 1
            ? this.bodyChunks[0]!
            : Buffer.concat(this.bodyChunks, this.bodyReceived),
        );
      }
    } else {
      const merged =
        this.bodyChunks.length === 1
          ? this.bodyChunks[0]!
          : Buffer.concat(this.bodyChunks, this.bodyReceived);
      reply.binary = Buffer.from(merged.subarray(0, this.bodyExpected));
      if (merged.byteLength > this.bodyExpected) {
        this.headerBuf = Buffer.from(merged.subarray(this.bodyExpected));
      }
    }
    this.bodyChunks = [];
    this.bodyReceived = 0;
    this.bodyExpected = -1;
    this.line = "";
    this.replyId = undefined;
    return reply;
  }
}
