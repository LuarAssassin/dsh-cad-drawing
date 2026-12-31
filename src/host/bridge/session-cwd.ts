import type {
  DshPluginContext,
  DshToolExecuteContext,
  DshWorkingDirectoryService,
} from "../../shared/types.ts";
import * as os from "node:os";
import * as path from "node:path";
import { MiaotuPluginError, readCtxService } from "../../shared/types.ts";

export type SessionCwdResolver = (
  exec?: DshToolExecuteContext,
) => Promise<string | undefined>;

const SCHEME_URI_RE = /^[a-z][a-z0-9+.-]+:\/\//i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function extractSessionIdFromScope(scope: unknown): string | undefined {
  if (!isRecord(scope)) return undefined;
  const direct = cleanText(scope.sessionId) ?? cleanText(scope.id);
  if (direct) return direct;
  if (isRecord(scope.session)) {
    const nested = cleanText(scope.session.id);
    if (nested) return nested;
  }
  return undefined;
}

export function extractExecSessionId(
  exec?: DshToolExecuteContext,
): string | undefined {
  if (!exec) return undefined;
  return (
    cleanText(exec.sessionId) ??
    extractSessionIdFromScope(exec.agent) ??
    undefined
  );
}

export function assertLocalExecutionHost(
  exec?: DshToolExecuteContext,
  ctx?: DshPluginContext,
): void {
  const host = exec?.host;
  if (!host) return;
  const hostId = cleanText(host.id);
  const isRemoteFlag = host.remote === true;
  const hasExecHostRegistry = readCtxService(ctx, "execHosts") !== undefined;
  if (isRemoteFlag || (hostId && hostId !== "local" && hasExecHostRegistry)) {
    throw new MiaotuPluginError(
      "REMOTE_EXEC_HOST_UNSUPPORTED",
      `CAD engine runs on the local DSH host filesystem, while this session targets remote execution host "${hostId ?? "remote"}". Copy or sync the drawing into the local workspace before running cad_* tools.`,
    );
  }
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
  if (!sessionCwd) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      `Relative path "${trimmed}" requires an active session working directory; pass an absolute path or run inside a workspace session.`,
    );
  }
  return path.resolve(sessionCwd, expanded);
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
  if (!sessionCwd) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      `Relative path "${trimmed}" requires an active session working directory.`,
    );
  }
  return path.join(sessionCwd, expanded);
}

function extractSessionFromAgent(agent: unknown): unknown {
  if (!isRecord(agent)) return undefined;
  return isRecord(agent.session) ? agent.session : undefined;
}

function extractCwdFromSessionObject(session: unknown): string | undefined {
  if (!isRecord(session)) return undefined;
  if (isRecord(session.header)) {
    const headerCwd = cleanText(session.header.cwd);
    if (headerCwd) return headerCwd;
  }
  return cleanText(session.cwd);
}

export function createSessionCwdResolver(
  ctx?: DshPluginContext,
  getInjectedWorkingDir?: () => DshWorkingDirectoryService | undefined,
): SessionCwdResolver {
  return async (exec?: DshToolExecuteContext): Promise<string | undefined> => {
    const hostCwd = cleanText(exec?.host?.cwd);
    if (hostCwd) return hostCwd;

    const explicitCwd = cleanText(exec?.cwd);
    if (explicitCwd) return explicitCwd;

    const workingDir =
      getInjectedWorkingDir?.() ?? readCtxService(ctx, "workingDirectory");

    const sessionId = extractExecSessionId(exec);
    const resolvedAgent =
      exec?.agent ??
      (sessionId ? readCtxService(ctx, "agents")?.get?.(sessionId) : undefined);

    if (resolvedAgent && typeof workingDir?.ensure === "function") {
      try {
        const ensured = cleanText(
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
        const current = cleanText(workingDir.get(session));
        if (current) return current;
      } catch {}
    }

    const sessionCwd = extractCwdFromSessionObject(session);
    if (sessionCwd) return sessionCwd;

    if (isRecord(resolvedAgent)) {
      const agentDirectCwd = cleanText(resolvedAgent.cwd);
      if (agentDirectCwd) return agentDirectCwd;
    }

    return cleanText(workingDir?.defaultDirectory);
  };
}
