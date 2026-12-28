import { MiaotuPluginError } from "./types.ts";

export interface DeepLinkTarget {
  path: string;
  layout?: string;
  sheet?: number;
  handle?: string;
}

const WINDOWS_ABS_RE = /^[A-Z]:[\\/]/i;
const HEX_HANDLE_RE = /^[0-9A-F]{1,16}$/i;
const UNSAFE_SCHEME_RE = /^[a-z][a-z0-9+.-]+:\/\//i;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function isAbsoluteDrawingPath(rawPath: string): boolean {
  if (rawPath.startsWith("/")) {
    return !rawPath.startsWith("//") && !rawPath.startsWith("/\\");
  }
  return WINDOWS_ABS_RE.test(rawPath);
}

export function validateSafeDrawingPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.length === 0) {
    throw new MiaotuPluginError(
      "UNSAFE_DEEP_LINK",
      "Drawing path is required.",
    );
  }
  if (hasControlChars(trimmed)) {
    throw new MiaotuPluginError(
      "UNSAFE_DEEP_LINK",
      "Drawing path contains disallowed control characters.",
    );
  }
  if (UNSAFE_SCHEME_RE.test(trimmed)) {
    throw new MiaotuPluginError(
      "UNSAFE_DEEP_LINK",
      "Drawing path must be a local filesystem path, not a URI.",
    );
  }
  if (!isAbsoluteDrawingPath(trimmed)) {
    throw new MiaotuPluginError(
      "UNSAFE_DEEP_LINK",
      "Drawing path must be an absolute local path.",
    );
  }
  const normalizedSegments = trimmed.split(/[\\/]+/);
  if (normalizedSegments.includes("..")) {
    throw new MiaotuPluginError(
      "UNSAFE_DEEP_LINK",
      "Drawing path must not contain parent traversal segments.",
    );
  }
  return trimmed;
}

export function buildMiaotuDeepLink(target: DeepLinkTarget): string {
  const safePath = validateSafeDrawingPath(target.path);
  const params = new URLSearchParams();
  params.set("path", safePath);

  if (target.layout !== undefined) {
    const layout = target.layout.trim();
    if (layout.length > 0) {
      if (hasControlChars(layout)) {
        throw new MiaotuPluginError(
          "UNSAFE_DEEP_LINK",
          "Layout name contains disallowed control characters.",
        );
      }
      params.set("layout", layout);
    }
  }

  if (target.sheet !== undefined) {
    if (!Number.isInteger(target.sheet) || target.sheet < 0) {
      throw new MiaotuPluginError(
        "UNSAFE_DEEP_LINK",
        "Sheet index must be a non-negative integer.",
      );
    }
    params.set("sheet", String(target.sheet));
  }

  if (target.handle !== undefined) {
    const handle = target.handle.trim();
    if (handle.length > 0) {
      if (!HEX_HANDLE_RE.test(handle)) {
        throw new MiaotuPluginError(
          "UNSAFE_DEEP_LINK",
          "Entity handle must be a 1-16 character hexadecimal string.",
        );
      }
      params.set("handle", handle.toUpperCase());
    }
  }

  return `miaotu://open?${params.toString()}`;
}
