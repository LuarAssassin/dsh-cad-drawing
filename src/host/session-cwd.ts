import type {
  DshPluginContext,
  DshToolExecuteContext,
  DshWorkingDirectoryService,
} from "../shared/types.ts";
import * as os from "node:os";
import * as path from "node:path";
import { readCtxService } from "../shared/types.ts";
import { extractExecSessionId } from "./viewer-state.ts";

export type SessionCwdResolver = (
  exec?: DshToolExecuteContext,
) => Promise<string | undefined>;

const SCHEME_URI_RE = /^[a-z][a-z0-9+.-]+:\/\//i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function cleanDir(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function isAnyAbsolutePath(value: string): boolean {
  return path.isAbsolute(value) || path.win32.isAbsolute(value);
}

export function expandHomePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

export function resolvePathWithCwd(
  rawPath: string,
  sessionCwd?: string,
): string {
  const trimmed = rawPath.trim();
  if (trimmed.length === 0 || SCHEME_URI_RE.test(trimmed)) {
    return trimmed;
  }
  const expanded = expandHomePath(trimmed);
  if (isAnyAbsolutePath(expanded)) {
    return expanded;
  }
  return sessionCwd
    ? path.resolve(sessionCwd, expanded)
    : path.resolve(expanded);
}

export function resolveDesktopTargetPath(
  rawPath: string,
  sessionCwd?: string,
): string {
  const trimmed = rawPath.trim();
  if (
    trimmed.length === 0 ||
    SCHEME_URI_RE.test(trimmed) ||
    trimmed.split(/[\\/]+/).includes("..")
  ) {
    return trimmed;
  }
  const expanded = expandHomePath(trimmed);
  if (isAnyAbsolutePath(expanded)) {
    return expanded;
  }
  return path.join(sessionCwd ?? process.cwd(), expanded);
}

function extractSessionFromAgent(agent: unknown): unknown {
  if (!isRecord(agent)) return undefined;
  return isRecord(agent.session) ? agent.session : undefined;
}

function extractCwdFromSessionObject(session: unknown): string | undefined {
  if (!isRecord(session)) return undefined;
  if (isRecord(session.header)) {
    const headerCwd = cleanDir(session.header.cwd);
    if (headerCwd) return headerCwd;
  }
  return cleanDir(session.cwd);
}

export function createSessionCwdResolver(
  ctx?: DshPluginContext,
  getInjectedWorkingDir?: () => DshWorkingDirectoryService | undefined,
): SessionCwdResolver {
  return async (exec?: DshToolExecuteContext): Promise<string | undefined> => {
    const hostCwd = cleanDir(exec?.host?.cwd);
    if (hostCwd) return hostCwd;

    const explicitCwd = cleanDir(exec?.cwd);
    if (explicitCwd) return explicitCwd;

    const workingDir =
      getInjectedWorkingDir?.() ?? readCtxService(ctx, "workingDirectory");

    const sessionId = extractExecSessionId(exec);
    const resolvedAgent =
      exec?.agent ??
      (sessionId ? readCtxService(ctx, "agents")?.get?.(sessionId) : undefined);

    if (resolvedAgent && typeof workingDir?.ensure === "function") {
      try {
        const ensured = cleanDir(
          await workingDir.ensure(resolvedAgent, exec?.signal),
        );
        if (ensured) return ensured;
      } catch {}
    }

    const session =
      extractSessionFromAgent(resolvedAgent) ??
      (sessionId
        ? readCtxService(ctx, "sessions")?.get?.(sessionId)
        : undefined);

    if (session && typeof workingDir?.get === "function") {
      try {
        const current = cleanDir(workingDir.get(session));
        if (current) return current;
      } catch {}
    }

    const sessionCwd = extractCwdFromSessionObject(session);
    if (sessionCwd) return sessionCwd;

    if (isRecord(resolvedAgent)) {
      const agentDirectCwd = cleanDir(resolvedAgent.cwd);
      if (agentDirectCwd) return agentDirectCwd;
    }

    return cleanDir(workingDir?.defaultDirectory);
  };
}
