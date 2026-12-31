import type { MiaotuRpcApi } from "./types.ts";

export type DshImageMediaType =
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/gif";

export interface DshImageDimensions {
  readonly width: number;
  readonly height: number;
}

export interface DshImageAttachmentRef {
  readonly attachmentId: string;
  readonly mediaType: DshImageMediaType;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly originalDimensions?: DshImageDimensions;
  readonly name?: string;
}

export interface DshSaveImageInput {
  readonly data: Uint8Array;
  readonly mediaType: DshImageMediaType;
  readonly name?: string;
}

export interface DshImageAttachmentLimits {
  readonly maxImagesPerMessage: number;
  readonly maxMessageImageBytes: number;
  readonly maxImageBytes: number;
  readonly maxImagePixels: number;
  readonly maxImageDimension: number;
  readonly mediaTypes?: readonly string[];
}

export interface DshAttachmentsService {
  readonly imageLimits?: DshImageAttachmentLimits;
  saveImages?: (
    inputs: readonly DshSaveImageInput[],
  ) => Promise<readonly DshImageAttachmentRef[]>;
  isAttachmentError?: (error: unknown) => boolean;
}

export interface DshLlmService {
  resolveModelInfo?: (
    provider: string,
    model: string,
    signal?: AbortSignal,
  ) => Promise<{ readonly inputModalities?: readonly string[] }>;
}

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; attachment: DshImageAttachmentRef }
  | { type: string; [key: string]: unknown };

export interface DshToolOutputDefinition<TInput = unknown, TOutput = unknown> {
  schema: Record<string, unknown>;
  render: (args: TInput, value: TOutput) => ContentBlock[];
  presentationMeta?: (args: TInput, value: TOutput) => Record<string, unknown>;
}

export interface DshToolHostTarget {
  readonly id?: string;
  readonly cwd?: string;
  readonly remote?: boolean;
}

export interface DshToolExecuteContext {
  signal?: AbortSignal;
  sessionId?: string;
  callId?: string;
  agent?: unknown;
  cwd?: string;
  host?: DshToolHostTarget;
}

export interface DshToolDefinition<TInput = unknown, TOutput = unknown> {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  output: DshToolOutputDefinition<TInput, TOutput>;
  execute: (
    input: TInput,
    context?: DshToolExecuteContext,
  ) => Promise<TOutput> | TOutput;
  isConcurrencySafe?: (args: unknown) => boolean;
}

export interface DshToolsService {
  register: (definition: DshToolDefinition) => (() => void) | void;
}

export interface DshWorkingDirectoryService {
  ensure?: (agent: unknown, signal?: AbortSignal) => Promise<string>;
  get?: (session: unknown) => string;
  defaultDirectory?: string;
}

export interface DshSessionsService {
  get?: (sessionId: string) => unknown;
}

export interface DshSystemPromptAssembleContext {
  session?: { readonly id?: string };
  scope?: unknown;
  agent?: unknown;
  signal?: AbortSignal;
}

export interface DshPromptSection {
  readonly name: string;
  readonly order: number;
  readonly text: string | ((context: DshSystemPromptAssembleContext) => string);
  readonly interpolate?: boolean;
  readonly replacement?: string;
  readonly retirement?: string;
}

export interface DshPromptContext {
  readonly name: string;
  readonly order: number;
  readonly text: string | ((context: DshSystemPromptAssembleContext) => string);
  readonly interpolate?: boolean;
  readonly required?: boolean;
}

export interface DshSystemPromptService {
  section?: (section: DshPromptSection) => (() => void) | void;
  context?: (context: DshPromptContext) => (() => void) | void;
  getSectionOrder?: (name: string) => number;
  getContextOrder?: (name: string) => number;
}

export interface DshAgentsService {
  get?: (sessionId: string) => unknown;
  list?: () => unknown[];
  turnBoundaryOf?: (session: unknown) => {
    readonly openTurnStartSeq: number | null;
    readonly lastTurn: number;
  };
}

export interface DshSkillResourceBase {
  kind: "directory";
  path: string;
}

export interface DshSkillInvocation {
  readonly modelInvocable: boolean;
  readonly userInvocable: boolean;
}

export interface DshSkillCandidate {
  name: string;
  description: string;
  invocation: DshSkillInvocation;
  provider: string;
  source: "bundled" | string;
  rank: number;
  locator: string;
  resourceBase?: DshSkillResourceBase;
}

export interface DshSkillDefinition {
  name: string;
  description: string;
  invocation: DshSkillInvocation;
  provider: string;
  source: "bundled" | string;
  resourceBase?: DshSkillResourceBase;
  content: string;
}

export interface DshSkillProvider {
  name: string;
  list: () => Promise<DshSkillCandidate[]>;
  get: (candidate: DshSkillCandidate) => Promise<DshSkillDefinition>;
}

export interface DshSkillsService {
  registerProvider?: (
    create: (control: unknown) => DshSkillProvider,
  ) => (() => void) | void;
}

export interface DshSettingsScope {
  get?: () => unknown | Promise<unknown>;
  replace?: (value: unknown) => void | Promise<void>;
  update?: (patch: Record<string, unknown>) => void | Promise<void>;
}

export interface DshSettingsService {
  register?: (
    namespace: string,
    options?: Record<string, unknown>,
  ) => DshSettingsScope | void;
  get?: (namespace: string) => unknown | Promise<unknown>;
  replace?: (namespace: string, value: unknown) => void | Promise<void>;
  set?: (namespace: string, value: unknown) => void | Promise<void>;
}

export interface DshJobOutcome {
  status: "completed" | "killed" | "failed";
  detail?: string;
  exitCode?: number;
  result?: string;
}

export interface DshJobRunHandle {
  readonly id?: string;
  append?: (chunk: string) => void;
  updateProgress?: (line: string) => void;
  signal?: AbortSignal;
}

export interface DshJobSpec {
  cancel: (reason?: string) => void;
  done: Promise<DshJobOutcome | void>;
}

export interface DshJobStartOptions {
  kind: string;
  label: string;
  description?: string;
  owner?: string;
  run: (handle: DshJobRunHandle) => DshJobSpec;
}

export interface DshJobStarted {
  id: string;
}

export interface DshJobsService {
  start?: (options: DshJobStartOptions) => string | DshJobStarted;
}

export interface DshTypertService {
  has?: (pkg: string) => boolean;
  listPackages?: (filter?: { package?: string; face?: string }) => unknown[];
  register?: (manifest: unknown) => (() => void) | void;
}

export interface DshLoggerService {
  info?: (message: string) => void;
  warn?: (message: string) => void;
  error?: (message: string) => void;
  debug?: (message: string) => void;
}

export type DshHomePathService = string | (() => string);

export interface DshConnectionFetchRoute {
  readonly path: string;
  readonly methods: readonly ("GET" | "HEAD")[];
  readonly requestBody: "buffered";
  readonly fetch: (request: Request) => Promise<Response>;
}

export interface DshConnectionService {
  fetch?: {
    register?: (
      route: DshConnectionFetchRoute,
    ) => (() => void | Promise<void>) | void;
  };
}

export interface DshHostServiceMap {
  dshHomePath: DshHomePathService;
  tools: DshToolsService;
  skills: DshSkillsService;
  systemPrompt: DshSystemPromptService;
  workingDirectory: DshWorkingDirectoryService;
  sessions: DshSessionsService;
  agents: DshAgentsService;
  settings: DshSettingsService;
  jobs: DshJobsService;
  attachments: DshAttachmentsService;
  llm: DshLlmService;
  typert: DshTypertService;
  loader: unknown;
  logger: DshLoggerService;
  connection: DshConnectionService;
  miaotu: MiaotuRpcApi;
}

export interface DshPluginContext {
  dshHomePath?: DshHomePathService;
  tools?: DshToolsService;
  skills?: DshSkillsService;
  systemPrompt?: DshSystemPromptService;
  workingDirectory?: DshWorkingDirectoryService;
  sessions?: DshSessionsService;
  agents?: DshAgentsService;
  settings?: DshSettingsService;
  jobs?: DshJobsService;
  attachments?: DshAttachmentsService;
  llm?: DshLlmService;
  typert?: DshTypertService;
  loader?: unknown;
  logger?: DshLoggerService;
  connection?: DshConnectionService;
  miaotu?: MiaotuRpcApi;
  get?: (key: string) => unknown;
  provide?: (key: string, value: unknown) => (() => void) | void;
  inject?: (
    deps: readonly string[],
    callback: (subCtx: DshPluginContext) => (() => void) | void,
  ) => (() => void) | { dispose?: () => void } | void;
  effect?: (setup: () => (() => void | Promise<void>) | void) => void;
  on?: (
    event: string,
    listener: (...args: unknown[]) => void | Promise<void>,
  ) => (() => void) | void;
}

export function readCtxService<K extends keyof DshHostServiceMap>(
  ctx: DshPluginContext | null | undefined,
  key: K,
): DshHostServiceMap[K] | undefined;
export function readCtxService<T>(
  ctx: DshPluginContext | null | undefined,
  key: string,
): T | undefined;
export function readCtxService(
  ctx: DshPluginContext | null | undefined,
  key: string,
): unknown {
  if (!ctx) return undefined;
  if (typeof ctx.get === "function") {
    try {
      const value = ctx.get(key);
      if (value !== undefined) return value;
    } catch {
      return undefined;
    }
  }
  try {
    if (Object.hasOwn(ctx, key)) {
      return Reflect.get(ctx, key);
    }
  } catch {
    return undefined;
  }
  return undefined;
}
