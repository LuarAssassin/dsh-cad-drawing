import type { Bounds } from "./cli-types.ts";

export function parseDshFileResourceAddress(address: string): {
  path: string;
  isRemoteHost: boolean;
  sessionId?: string;
} | null {
  const match =
    /^dsh-resource:\/\/file\/(absolute|session\/([^/?#]+))\/([^?#]+)(?:\?([^#]*))?(?:#.*)?$/.exec(
      address,
    );
  if (!match?.[3]) return null;
  try {
    const sessionId = match[2] ? decodeURIComponent(match[2]) : undefined;
    const raw = match[3];
    let path = decodeURIComponent(raw).replaceAll("\\", "/");
    if (!path || path.includes("\0") || /^\/+$/u.test(path)) return null;
    if (
      match[1] === "absolute" &&
      raw.startsWith("/") &&
      !path.startsWith("//")
    ) {
      path = `/${path}`;
    } else if (!path.startsWith("/") && !/^[a-z]:\//i.test(path)) {
      path = `/${path}`;
    }
    const isRemoteHost = (match[4] ?? "").split("&").some((part) => {
      const [key, ...value] = part.split("=");
      return (
        decodeURIComponent(key ?? "") === "host" &&
        decodeURIComponent(value.join("=")).length > 0
      );
    });
    return {
      path,
      isRemoteHost,
      ...(sessionId ? { sessionId } : {}),
    };
  } catch {
    return null;
  }
}

export function isCadDrawingPath(filePath: string): boolean {
  return /\.(?:dwg(?:\.\.octet-stream)?|dxf|ncad)$/i.test(filePath);
}

export type WorldBbox = [number, number, number, number];

export function computeVisibleWorldBbox({
  containerWidth,
  containerHeight,
  naturalWidth,
  naturalHeight,
  tx,
  ty,
  scale,
  viewportBounds,
}: {
  containerWidth: number;
  containerHeight: number;
  naturalWidth: number;
  naturalHeight: number;
  tx: number;
  ty: number;
  scale: number;
  viewportBounds: Bounds;
}): WorldBbox | null {
  const { min_x, min_y, max_x, max_y } = viewportBounds;
  const dx = max_x - min_x;
  const dy = max_y - min_y;
  if (
    ![
      containerWidth,
      containerHeight,
      naturalWidth,
      naturalHeight,
      scale,
      dx,
      dy,
    ].every((n) => Number.isFinite(n) && n > 0) ||
    !Number.isFinite(tx) ||
    !Number.isFinite(ty)
  )
    return null;
  const ratio =
    Math.min(containerWidth / naturalWidth, containerHeight / naturalHeight) *
    scale;
  const width = naturalWidth * ratio;
  const height = naturalHeight * ratio;
  const left = (containerWidth - width) / 2 + tx;
  const top = (containerHeight - height) / 2 + ty;
  const x0 = min_x + Math.max(0, -left / width) * dx;
  const x1 = min_x + Math.min(1, (containerWidth - left) / width) * dx;
  const y0 = max_y - Math.min(1, (containerHeight - top) / height) * dy;
  const y1 = max_y - Math.max(0, -top / height) * dy;
  return x0 < x1 && y0 < y1 ? [x0, y0, x1, y1] : null;
}
