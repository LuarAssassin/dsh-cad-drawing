import type { MiaotuRpcApi } from "../shared/types.ts";
import type { DshClientContext, RawRemoteNamespace } from "./client-types.ts";
import { TYPERT_NAMESPACE } from "../shared/types.ts";
import { unwrapRemoteResult } from "../typert/contract.ts";

export function readOptionalClientService<T>(
  ctx: DshClientContext,
  key: string,
): T | undefined {
  if (typeof ctx.get === "function") {
    try {
      const value = ctx.get(key);
      if (value !== undefined) return value as T;
    } catch {
      return undefined;
    }
  }
  try {
    if (Object.hasOwn(ctx, key)) {
      return Reflect.get(ctx, key) as T | undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function wrapVectorNamespace(raw: RawRemoteNamespace): Partial<MiaotuRpcApi> {
  const { openVector, readVectorTiles, closeVector } = raw;
  if (!openVector || !readVectorTiles || !closeVector) return {};
  return {
    openVector: async (input) => unwrapRemoteResult(await openVector(input)),
    readVectorTiles: async (input) =>
      unwrapRemoteResult(await readVectorTiles(input)),
    closeVector: async (input) => unwrapRemoteResult(await closeVector(input)),
  };
}

function wrapViewerStateNamespace(
  raw: RawRemoteNamespace,
): Pick<MiaotuRpcApi, "getViewerState" | "syncViewerState"> {
  const { getViewerState, syncViewerState } = raw;
  return {
    ...(getViewerState
      ? {
          getViewerState: async (input) =>
            unwrapRemoteResult(await getViewerState(input)),
        }
      : {}),
    ...(syncViewerState
      ? {
          syncViewerState: async (input) =>
            unwrapRemoteResult(await syncViewerState(input)),
        }
      : {}),
  };
}

export function wrapRemoteNamespace(raw: RawRemoteNamespace): MiaotuRpcApi {
  return {
    ...wrapVectorNamespace(raw),
    ...wrapViewerStateNamespace(raw),
    async getState() {
      return unwrapRemoteResult(await raw.getState());
    },
    async updateSettings(patch) {
      return unwrapRemoteResult(await raw.updateSettings(patch));
    },
    async addFontDir(dir) {
      return unwrapRemoteResult(await raw.addFontDir(dir));
    },
    async removeFontDir(dir) {
      return unwrapRemoteResult(await raw.removeFontDir(dir));
    },
    async checkBinary() {
      return unwrapRemoteResult(await raw.checkBinary());
    },
    async downloadBinary() {
      return unwrapRemoteResult(await raw.downloadBinary());
    },
    async detectDesktopApp() {
      return unwrapRemoteResult(await raw.detectDesktopApp());
    },
    async openInDesktop(input) {
      return unwrapRemoteResult(await raw.openInDesktop(input));
    },
    async previewDrawing(input) {
      return unwrapRemoteResult(await raw.previewDrawing(input));
    },
    async searchDrawing(input) {
      return unwrapRemoteResult(await raw.searchDrawing(input));
    },
    async snapDrawing(input) {
      return unwrapRemoteResult(await raw.snapDrawing(input));
    },
    async exportDrawingPdf(input) {
      return unwrapRemoteResult(await raw.exportDrawingPdf(input));
    },
    async exportMeasurements(input) {
      return unwrapRemoteResult(await raw.exportMeasurements(input));
    },
    async getLastPreview(input) {
      return unwrapRemoteResult(
        await (input === undefined
          ? raw.getLastPreview()
          : raw.getLastPreview(input)),
      );
    },
    async setLastPreview(artifact, input) {
      return unwrapRemoteResult(
        await (input === undefined
          ? raw.setLastPreview(artifact)
          : raw.setLastPreview(artifact, input)),
      );
    },
  };
}

export function resolveRemoteApi(ctx: DshClientContext): MiaotuRpcApi | null {
  const raw =
    readOptionalClientService<RawRemoteNamespace>(
      ctx,
      `remote:${TYPERT_NAMESPACE}`,
    ) ??
    readOptionalClientService<RawRemoteNamespace>(
      ctx,
      `remote.${TYPERT_NAMESPACE}`,
    ) ??
    (ctx.remote && Object.hasOwn(ctx.remote, TYPERT_NAMESPACE)
      ? ctx.remote.miaotu
      : undefined);
  return raw ? wrapRemoteNamespace(raw) : null;
}
