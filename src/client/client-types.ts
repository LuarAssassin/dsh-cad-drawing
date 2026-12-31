import type * as React from "react";
import type { MiaotuRpcApi, ToolPresentationMeta } from "../shared/types.ts";
import type { RemoteResult, TYPERT_REMOTE } from "../typert/contract.ts";

export interface DshLocaleSnapshot {
  active: string;
}

export interface DshClientLocaleService {
  register?: (
    ns: string,
    locale: string,
    dict: Record<string, string>,
  ) => (() => void) | void;
  getLocale?: () => DshLocaleSnapshot | string;
  subscribe?: (listener: () => void) => (() => void) | void;
}

export type RawRemoteNamespace = {
  [K in keyof Required<MiaotuRpcApi>]?: (
    ...args: Parameters<NonNullable<MiaotuRpcApi[K]>>
  ) => Promise<
    | Awaited<ReturnType<NonNullable<MiaotuRpcApi[K]>>>
    | RemoteResult<Awaited<ReturnType<NonNullable<MiaotuRpcApi[K]>>>>
  >;
} & {
  [K in
    | "getState"
    | "updateSettings"
    | "addFontDir"
    | "removeFontDir"
    | "checkBinary"
    | "downloadBinary"
    | "detectDesktopApp"
    | "openInDesktop"
    | "previewDrawing"
    | "searchDrawing"
    | "snapDrawing"
    | "exportDrawingPdf"
    | "exportMeasurements"
    | "getLastPreview"
    | "setLastPreview"]: (
    ...args: Parameters<NonNullable<MiaotuRpcApi[K]>>
  ) => Promise<
    | Awaited<ReturnType<NonNullable<MiaotuRpcApi[K]>>>
    | RemoteResult<Awaited<ReturnType<NonNullable<MiaotuRpcApi[K]>>>>
  >;
};

export interface DshClientRemoteService {
  $mount?: (
    descriptor: typeof TYPERT_REMOTE,
  ) =>
    | Promise<(() => void | Promise<void>) | void>
    | (() => void | Promise<void>)
    | void;
  miaotu?: RawRemoteNamespace;
}

export interface DshSidebarRightServiceLike {
  openTab?: (kind: string) => void;
}

export interface DshSidebarRightTabsServiceLike {
  register?: (tab: {
    id: string;
    kind: string;
    multiple: boolean;
    priority: "extension";
    patterns: string[];
    canOpen: (address: string) => boolean;
    title: (address: string) => string;
    guide: Array<{
      id: string;
      order: number;
      title: () => string;
      description: () => string;
      icon: React.ComponentType;
    }>;
  }) => (() => void) | void;
}

export interface DshClientSlotsService {
  inject: (
    slotName: string,
    factory: () => (() => void) | void,
  ) => (() => void) | void;
  register: (
    options: Record<string, unknown>,
    component: React.ComponentType<SlotViewProps>,
  ) => (() => void) | void;
}

export interface DshClientConnectionServiceLike {
  generation?: {
    getSnapshot?: () => unknown;
    subscribe?: (listener: () => void) => (() => void) | void;
  };
}

export interface DshClientContext {
  locale?: DshClientLocaleService;
  remote?: DshClientRemoteService;
  connection?: DshClientConnectionServiceLike;
  slots?: DshClientSlotsService;
  sidebarRight?: DshSidebarRightServiceLike;
  sidebarRightTabs?: DshSidebarRightTabsServiceLike;
  get?: (name: string) => unknown;
  on?: (event: string, listener: () => void) => (() => void) | void;
  inject?: (
    deps: readonly string[],
    callback: (subCtx: DshClientContext) => (() => void) | void,
  ) => (() => void) | { dispose?: () => void } | void;
  effect?: (setup: () => (() => void | Promise<void>) | void) => void;
}

export interface ToolCallBlockLike {
  readonly id?: string;
  readonly callId?: string;
  readonly phase?: "preparing" | "start" | "result";
  readonly meta?: unknown;
  readonly isError?: boolean;
  readonly error?: {
    readonly name?: string;
    readonly code?: string;
    readonly reason?: string;
  };
  readonly content?: ReadonlyArray<{
    readonly type?: string;
    readonly text?: string;
  }>;
}

export interface SlotViewProps {
  sessionId?: string;
  view?: "summary" | "page";
  locale?: string;
  api?: MiaotuRpcApi;
  useTabInfo?: () =>
    | {
        tab?: {
          kind?: string;
          visible?: boolean;
          signal?: AbortSignal;
          navigation?: { address?: string };
        };
      }
    | undefined;
  tab?: { kind?: string; visible?: boolean; signal?: AbortSignal };
  kind?: string;
  toolName?: string;
  phase?: "preparing" | "start" | "result";
  block?: ToolCallBlockLike;
  presentationMeta?: ToolPresentationMeta;
  meta?: ToolPresentationMeta;
}
