import type {
  DshPluginContext,
  DshToolDefinition,
  DshToolExecuteContext,
  PluginSettingsState,
  PreviewArtifact,
} from "../../shared/types.ts";
import type { CliRunner } from "../cli-runner.ts";
import type { DesktopAppManager } from "../desktop-app.ts";
import type { RenderSessionPool } from "../render-session.ts";
import type { ViewerStateTracker } from "../viewer-state.ts";
import * as os from "node:os";
import * as path from "node:path";
import {
  CAD_ENTRY_TOOL_NAMES,
  CAD_SPECIALIST_TOOL_NAMES,
  CAD_TOOL_NAMES,
  LEGACY_MIAOTU_TOOL_NAMES,
  LEGACY_SKILL_NAME,
  readCtxService,
  SKILL_NAME,
} from "../../shared/types.ts";
import {
  extractExecSessionId,
  extractSessionIdFromScope,
} from "../viewer-state.ts";
import { createBatchOpenTools } from "./batch-open-tools.ts";
import { createDeliverTools } from "./deliver-tools.ts";
import { createGeometryTools } from "./geometry-tools.ts";
import { createInspectTools } from "./inspect-tools.ts";
import { createViewerTool } from "./viewer-tool.ts";

export { CAD_ENTRY_TOOL_NAMES, CAD_SPECIALIST_TOOL_NAMES, CAD_TOOL_NAMES };

const ENTRY_NAME_SET = new Set<string>(CAD_ENTRY_TOOL_NAMES);
const RESUME_DECLARED_NAMES = new Set<string>([
  ...CAD_SPECIALIST_TOOL_NAMES,
  ...LEGACY_MIAOTU_TOOL_NAMES,
]);
const ACTIVATION_SKILL_NAMES = new Set<string>([SKILL_NAME, LEGACY_SKILL_NAME]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function hasPriorSpecialistDeclaration(agent: unknown): boolean {
  if (!isRecord(agent) || !isRecord(agent.session)) return false;
  const reqHeaderFn = agent.session.requestHeader;
  if (typeof reqHeaderFn !== "function") return false;
  try {
    const header = reqHeaderFn.call(agent.session);
    if (!isRecord(header) || !Array.isArray(header.tools)) return false;
    return header.tools.some(
      (item) =>
        isRecord(item) &&
        typeof item.name === "string" &&
        RESUME_DECLARED_NAMES.has(item.name),
    );
  } catch {
    return false;
  }
}

export class CadToolActivation {
  private readonly unlockedScopes = new WeakSet<object>();
  private readonly unlockedSessions = new Set<string>();
  private readonly viewerState?: ViewerStateTracker;

  constructor(viewerState?: ViewerStateTracker) {
    this.viewerState = viewerState;
  }

  unlockSession(sessionId: string | undefined): void {
    const clean = sessionId?.trim();
    if (clean) this.unlockedSessions.add(clean);
  }

  unlockScope(scope: unknown): void {
    if (isRecord(scope)) {
      this.unlockedScopes.add(scope);
    }
    const sid = extractSessionIdFromScope(scope);
    if (sid) this.unlockedSessions.add(sid);
  }

  unlockExec(exec?: DshToolExecuteContext): void {
    if (!exec) return;
    if (exec.agent) this.unlockScope(exec.agent);
    const sid = extractExecSessionId(exec);
    if (sid) this.unlockedSessions.add(sid);
  }

  isUnlocked(scope: unknown, ctx?: DshPluginContext): boolean {
    if (!isRecord(scope)) return false;
    if (this.unlockedScopes.has(scope)) return true;
    const sid = extractSessionIdFromScope(scope);
    if (sid && this.unlockedSessions.has(sid)) return true;
    if (this.viewerState?.hasOpenDrawing(sid)) {
      this.unlockScope(scope);
      return true;
    }
    if (hasPriorSpecialistDeclaration(scope)) {
      this.unlockScope(scope);
      return true;
    }
    const subagents = readCtxService(ctx, "subagents");
    if (typeof subagents?.rootOf === "function") {
      try {
        const root = subagents.rootOf(scope);
        if (root && root !== scope && isRecord(root)) {
          if (this.unlockedScopes.has(root)) {
            this.unlockScope(scope);
            return true;
          }
          const rootSid = extractSessionIdFromScope(root);
          if (
            (rootSid && this.unlockedSessions.has(rootSid)) ||
            this.viewerState?.hasOpenDrawing(rootSid)
          ) {
            this.unlockScope(scope);
            return true;
          }
        }
      } catch {
        return false;
      }
    }
    return false;
  }
}

export interface CreateMiaotuToolsOptions {
  ctx?: DshPluginContext;
  dshHome?: string;
  pool?: RenderSessionPool;
  viewerState?: ViewerStateTracker;
  activation?: CadToolActivation;
  cliRunner: CliRunner;
  desktopAppManager: DesktopAppManager;
  getSettings: () => PluginSettingsState;
  onPreviewArtifact?: (artifact: PreviewArtifact, sessionId?: string) => void;
}

export function createMiaotuTools(
  options: CreateMiaotuToolsOptions,
): DshToolDefinition[] {
  const resolveActiveFile = (exec?: DshToolExecuteContext): string | null =>
    options.viewerState?.resolveOpenFile(extractExecSessionId(exec)) ?? null;
  const onUnlock = (exec?: DshToolExecuteContext): void => {
    options.activation?.unlockExec(exec);
  };
  const dshHome = options.dshHome ?? path.join(os.tmpdir(), "dsh-cad");

  const viewerTool = options.viewerState
    ? [
        createViewerTool({
          cliRunner: options.cliRunner,
          dshHome,
          pool: options.pool,
          viewerState: options.viewerState,
          getSettings: options.getSettings,
          onPreviewArtifact: options.onPreviewArtifact,
          onUnlock,
        }),
      ]
    : [];

  return [
    ...viewerTool,
    ...createInspectTools({
      cliRunner: options.cliRunner,
      resolveActiveFile,
      onUnlock,
    }),
    ...createGeometryTools({
      cliRunner: options.cliRunner,
      getSettings: options.getSettings,
      resolveActiveFile,
      onPreviewArtifact: options.onPreviewArtifact,
    }),
    ...createDeliverTools({
      cliRunner: options.cliRunner,
      dshHome,
      getSettings: options.getSettings,
      resolveActiveFile,
      onPreviewArtifact: options.onPreviewArtifact,
    }),
    ...createBatchOpenTools({
      ctx: options.ctx,
      cliRunner: options.cliRunner,
      desktopAppManager: options.desktopAppManager,
      getSettings: options.getSettings,
      resolveActiveFile,
    }),
  ];
}

function bindActivationEvents(
  ctx: DshPluginContext,
  activation: CadToolActivation,
): Array<() => void> {
  const disposers: Array<() => void> = [];
  if (typeof ctx.on !== "function") return disposers;

  const offToolResult = ctx.on("tools/result", (execArg, resultArg) => {
    if (!isRecord(execArg)) return;
    if (isRecord(resultArg) && resultArg.isError === true) return;
    const toolName = typeof execArg.name === "string" ? execArg.name : "";
    if (ENTRY_NAME_SET.has(toolName)) {
      activation.unlockScope(execArg.agent);
      return;
    }
    if (toolName === "skill" && isRecord(execArg.arguments)) {
      const skillName = execArg.arguments.name;
      if (
        typeof skillName === "string" &&
        ACTIVATION_SKILL_NAMES.has(skillName)
      ) {
        activation.unlockScope(execArg.agent);
      }
    }
  });
  if (typeof offToolResult === "function") disposers.push(offToolResult);

  const offSessionEvent = ctx.on("session/event", (sessionArg, eventArg) => {
    if (!isRecord(sessionArg) || !isRecord(eventArg)) return;
    if (eventArg.type !== "user/message" || !isRecord(eventArg.data)) return;
    const src = eventArg.data.source;
    if (
      isRecord(src) &&
      src.kind === "skill-invocation" &&
      typeof src.name === "string" &&
      ACTIVATION_SKILL_NAMES.has(src.name)
    ) {
      const sid = typeof sessionArg.id === "string" ? sessionArg.id : undefined;
      activation.unlockSession(sid);
      if (sid) {
        const agent = readCtxService(ctx, "agents")?.get?.(sid);
        if (agent) activation.unlockScope(agent);
      }
    }
  });
  if (typeof offSessionEvent === "function") disposers.push(offSessionEvent);

  const offAgentCreated = ctx.on("agent/created", (payload) => {
    if (isRecord(payload) && hasPriorSpecialistDeclaration(payload.agent)) {
      activation.unlockScope(payload.agent);
    }
  });
  if (typeof offAgentCreated === "function") disposers.push(offAgentCreated);

  const existingAgents = readCtxService(ctx, "agents")?.list?.();
  if (Array.isArray(existingAgents)) {
    for (const agent of existingAgents) {
      if (hasPriorSpecialistDeclaration(agent)) activation.unlockScope(agent);
    }
  }

  return disposers;
}

export function registerMiaotuTools(
  ctx: DshPluginContext,
  tools: readonly DshToolDefinition[],
  activation?: CadToolActivation,
): () => void {
  const toolsSvc = readCtxService(ctx, "tools");
  if (typeof toolsSvc?.register !== "function") {
    return () => {};
  }
  const disposers: Array<() => void> = [];

  if (activation && typeof toolsSvc.include === "function") {
    const entryTools = tools.filter((t) => ENTRY_NAME_SET.has(t.name));
    const specialistTools = tools.filter((t) => !ENTRY_NAME_SET.has(t.name));
    const specialistByName = new Map(
      specialistTools.map((tool) => [tool.name, tool]),
    );

    for (const tool of entryTools) {
      const off = toolsSvc.register(tool);
      if (typeof off === "function") disposers.push(off);
    }

    const offInclude = toolsSvc.include({
      get(name, scope) {
        const found = specialistByName.get(name);
        if (!found) return undefined;
        if (scope === undefined) return found;
        return activation.isUnlocked(scope, ctx) ? found : undefined;
      },
      getAll(scope) {
        if (scope === undefined) return [...specialistTools];
        return activation.isUnlocked(scope, ctx) ? [...specialistTools] : [];
      },
    });
    if (typeof offInclude === "function") disposers.push(offInclude);
    disposers.push(...bindActivationEvents(ctx, activation));
  } else {
    for (const tool of tools) {
      const dispose = toolsSvc.register(tool);
      if (typeof dispose === "function") {
        disposers.push(dispose);
      }
    }
  }

  return () => {
    while (disposers.length > 0) {
      const fn = disposers.pop();
      try {
        fn?.();
      } catch {
        continue;
      }
    }
  };
}
