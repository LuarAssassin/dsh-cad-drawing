import type {
  DshImageAttachmentRef,
  DshPluginContext,
  DshToolExecuteContext,
} from "../../shared/types.ts";
import * as fs from "node:fs";
import * as path from "node:path";
import { readCtxService } from "../../shared/types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function doesCurrentRouteAcceptImages(
  ctx: DshPluginContext | undefined,
  exec: DshToolExecuteContext | undefined,
): Promise<boolean> {
  const llm = readCtxService(ctx, "llm");
  if (typeof llm?.resolveModelInfo !== "function") {
    return true;
  }
  const agent = exec?.agent;
  if (!isRecord(agent)) return true;

  let provider: string | undefined;
  let model: string | undefined;
  const session = isRecord(agent.session) ? agent.session : undefined;
  if (session && typeof session.requestHeader === "function") {
    try {
      const header: unknown = session.requestHeader();
      if (isRecord(header) && isRecord(header.config)) {
        if (typeof header.config.provider === "string") {
          provider = header.config.provider;
        }
        if (typeof header.config.model === "string") {
          model = header.config.model;
        }
      }
    } catch {}
  }
  if ((!provider || !model) && isRecord(agent.options)) {
    if (!provider && typeof agent.options.provider === "string") {
      provider = agent.options.provider;
    }
    if (!model && typeof agent.options.model === "string") {
      model = agent.options.model;
    }
  }
  if (!provider || !model) return true;
  try {
    const info = await llm.resolveModelInfo(provider, model, exec?.signal);
    if (Array.isArray(info?.inputModalities)) {
      return info.inputModalities.includes("image");
    }
  } catch {
    return false;
  }
  return true;
}

export async function trySavePngAttachment(options: {
  ctx?: DshPluginContext;
  exec?: DshToolExecuteContext;
  pngBytes?: Uint8Array;
  filePath: string;
}): Promise<DshImageAttachmentRef | null> {
  const attachments = readCtxService(options.ctx, "attachments");
  if (typeof attachments?.saveImages !== "function") {
    return null;
  }
  if (!(await doesCurrentRouteAcceptImages(options.ctx, options.exec))) {
    return null;
  }
  let bytes = options.pngBytes;
  if (!bytes) {
    try {
      if (!fs.existsSync(options.filePath)) return null;
      bytes = fs.readFileSync(options.filePath);
    } catch {
      return null;
    }
  }
  const maxBytes = attachments.imageLimits?.maxImageBytes;
  if (typeof maxBytes === "number" && bytes.byteLength > maxBytes) {
    return null;
  }
  try {
    const refs = await attachments.saveImages([
      {
        data: bytes,
        mediaType: "image/png",
        name: path.basename(options.filePath) || "cad-render.png",
      },
    ]);
    return refs[0] ?? null;
  } catch {
    return null;
  }
}

export function tryPresentDeliverable(options: {
  ctx?: DshPluginContext;
  exec?: DshToolExecuteContext;
  filePath: string;
  description: string;
}): boolean {
  const agent = options.exec?.agent;
  if (!isRecord(agent) || !isRecord(agent.session)) return false;
  const session = agent.session;
  if (typeof session.append !== "function") return false;
  const agentsSvc = readCtxService(options.ctx, "agents");
  if (typeof agentsSvc?.turnBoundaryOf !== "function") return false;
  try {
    const boundary = agentsSvc.turnBoundaryOf(session);
    if (boundary.openTurnStartSeq === null) return false;
    session.append("deliverables/presented", {
      turn: boundary.lastTurn,
      callId: options.exec?.callId ?? `cad-${Date.now()}`,
      files: [
        {
          path: path.resolve(options.filePath),
          description: options.description,
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}
