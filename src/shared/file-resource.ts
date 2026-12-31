import type { Bounds } from "./cli-types.ts";

const FILE_ADDRESS_PREFIX = "dsh-resource://file/";

function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/%3A/gi, ":");
}

function encodePath(filePath: string): string {
  return filePath.split("/").map(encodeSegment).join("/");
}

export function buildDshFileResourceAddress(
  filePath: string,
  sessionId?: string,
  hostId?: string,
): string {
  const normalized = filePath.replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
  const cleanSid = sessionId?.trim();
  if (cleanSid) {
    const query =
      hostId && hostId.trim().length > 0
        ? `?host=${encodeURIComponent(hostId.trim())}`
        : "";
    return `${FILE_ADDRESS_PREFIX}session/${encodeSegment(cleanSid)}/${encodePath(normalized)}${query}`;
  }
  const unc = normalized.startsWith("//");
  const stripped = normalized.replace(/^\/+/, "");
  return `${FILE_ADDRESS_PREFIX}absolute/${unc ? "/" : ""}${encodePath(stripped)}`;
}

function isDriveSegment(segment: string | undefined): boolean {
  return segment !== undefined && /^[a-z]:$/i.test(segment);
}

function parseHostQuery(
  address: string,
  suffixStart: number,
): string | undefined {
  if (suffixStart === -1 || address[suffixStart] !== "?") return undefined;
  const hash = address.indexOf("#", suffixStart + 1);
  const query = address.slice(suffixStart + 1, hash === -1 ? undefined : hash);
  for (const part of query.split("&")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (decodeURIComponent(part.slice(0, eq)) !== "host") continue;
    const decoded = decodeURIComponent(part.slice(eq + 1));
    return decoded.length > 0 ? decoded : undefined;
  }
  return undefined;
}

export function parseDshFileResourceAddress(address: string): {
  path: string;
  isRemoteHost: boolean;
  sessionId?: string;
} | null {
  try {
    if (!address.startsWith(FILE_ADDRESS_PREFIX)) return null;
    const end = address.search(/[?#]/);
    const body = address.slice(
      FILE_ADDRESS_PREFIX.length,
      end === -1 ? undefined : end,
    );
    const [scope, ...rest] = body.split("/");
    const hostId = parseHostQuery(address, end);
    const isRemoteHost = hostId !== undefined && hostId !== "local";

    if (scope === "session") {
      const [rawSid, ...segments] = rest;
      if (!rawSid || segments.length === 0) return null;
      const sessionId = decodeURIComponent(rawSid);
      const filePath = segments
        .map(decodeURIComponent)
        .join("/")
        .replaceAll("\\", "/");
      if (!filePath || filePath.includes("\0") || /^\/+$/u.test(filePath)) {
        return null;
      }
      return {
        path: filePath,
        isRemoteHost,
        sessionId,
      };
    }

    if (scope === "absolute") {
      const unc = rest[0] === "" && rest.length > 1;
      const segments = (unc ? rest.slice(1) : rest).map(decodeURIComponent);
      if (segments.length === 0 || segments[0] === "") return null;
      const joined = segments.join("/").replaceAll("\\", "/");
      if (!joined || joined.includes("\0") || /^\/+$/u.test(joined)) {
        return null;
      }
      const filePath = unc
        ? `//${joined}`
        : isDriveSegment(segments[0]) || joined.startsWith("/")
          ? joined
          : `/${joined}`;
      return {
        path: filePath,
        isRemoteHost,
      };
    }

    return null;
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
