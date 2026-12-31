import type { AssetTokenDescriptor, MiaotuRpcApi } from "../../shared/types.ts";
import * as React from "react";

function decodeBase64(data: string): Uint8Array {
  const binary = atob(data);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function fetchAssetBlob(
  api: MiaotuRpcApi | null | undefined,
  asset: AssetTokenDescriptor,
  signal?: AbortSignal,
): Promise<Blob> {
  if (asset.route && typeof globalThis.fetch === "function") {
    try {
      const res = await globalThis.fetch(
        `${asset.route}?t=${encodeURIComponent(asset.token)}`,
        {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
          signal,
        },
      );
      if (res.ok) {
        const buf = await res.arrayBuffer();
        return new Blob([buf], { type: asset.mediaType });
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }
  if (!api) {
    throw new Error("RPC unavailable to fetch CAD asset.");
  }
  const fallback = await api.viewerQuery({
    kind: "readAsset",
    token: asset.token,
  });
  if (fallback.kind !== "readAsset") {
    throw new Error("Unexpected readAsset response.");
  }
  const bytes = decodeBase64(fallback.dataBase64);
  return new Blob([new Uint8Array(bytes)], { type: fallback.mediaType });
}

export async function resolveAssetObjectUrl(
  api: MiaotuRpcApi | null | undefined,
  asset: AssetTokenDescriptor,
  signal?: AbortSignal,
): Promise<{ url: string; revoke: () => void }> {
  const blob = await fetchAssetBlob(api, asset, signal);
  const url = URL.createObjectURL(blob);
  return {
    url,
    revoke: () => URL.revokeObjectURL(url),
  };
}

export async function downloadExportedAsset(
  api: MiaotuRpcApi | null | undefined,
  asset: AssetTokenDescriptor,
  fallbackFileName: string,
): Promise<void> {
  const blob = await fetchAssetBlob(api, asset);
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = asset.fileName || fallbackFileName;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function useAssetObjectUrl(
  api: MiaotuRpcApi | null | undefined,
  asset: AssetTokenDescriptor | null | undefined,
  directUrl?: string,
): string {
  const [resolvedUrl, setResolvedUrl] = React.useState<string>(
    () => directUrl ?? "",
  );
  const revokeRef = React.useRef<(() => void) | undefined>(undefined);
  const token = asset?.token ?? "";
  const route = asset?.route ?? null;
  const mediaType = asset?.mediaType ?? "image/png";

  React.useEffect(
    () => () => {
      revokeRef.current?.();
      revokeRef.current = undefined;
    },
    [],
  );

  React.useEffect(() => {
    if (directUrl) {
      revokeRef.current?.();
      revokeRef.current = undefined;
      setResolvedUrl(directUrl);
      return;
    }
    if (!token) {
      revokeRef.current?.();
      revokeRef.current = undefined;
      setResolvedUrl("");
      return;
    }
    const ctrl = new AbortController();
    void resolveAssetObjectUrl(api, { token, route, mediaType }, ctrl.signal)
      .then((resolved) => {
        if (ctrl.signal.aborted) {
          resolved.revoke();
          return;
        }
        revokeRef.current?.();
        revokeRef.current = resolved.revoke;
        setResolvedUrl(resolved.url);
      })
      .catch(() => {
        if (!ctrl.signal.aborted && !revokeRef.current) {
          setResolvedUrl("");
        }
      });
    return () => {
      ctrl.abort();
    };
  }, [api, directUrl, mediaType, route, token]);

  return directUrl || resolvedUrl;
}
