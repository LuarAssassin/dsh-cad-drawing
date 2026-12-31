import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export function resolveDshHome(
  explicitHome?: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const fromExplicit = explicitHome?.trim();
  if (fromExplicit) return path.resolve(fromExplicit);
  const fromEnv = env.DSH_HOME?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.join(os.homedir(), ".dsh");
}

export function mapPlatformAssetName(
  platform: NodeJS.Platform,
  arch: string,
): string {
  const ext = platform === "win32" ? ".exe" : "";
  const normalizedArch = arch === "arm64" ? "arm64" : "x64";
  const platformTag =
    platform === "darwin" ? "darwin" : platform === "win32" ? "win32" : "linux";
  return `miaotu-cli-${platformTag}-${normalizedArch}${ext}`;
}

export function getCachedBinaryPath(
  dshHome: string,
  version: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const filename = platform === "win32" ? "miaotu-cli.exe" : "miaotu-cli";
  return path.join(dshHome, "cache", "miaotu-cli", version, filename);
}

export function parseSha256Sums(content: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    const match = /^([0-9a-f]{64})[ \t]+\*?(\S.*)$/i.exec(line);
    if (!match) continue;
    const hash = match[1]?.toLowerCase();
    const rawName = match[2]?.trim();
    if (!hash || !rawName) continue;
    result.set(path.basename(rawName), hash);
  }
  return result;
}

export function isUsableBinaryFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0) return false;
    fs.accessSync(filePath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export function computeFileSha256(filePath: string): string {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

export function normalizeMirrorUrl(base: string, version: string): string {
  const trimmed = base.replace(/\/+$/, "");
  const versionSuffix = `/v${version}`;
  return trimmed.endsWith(versionSuffix)
    ? `${trimmed}/`
    : `${trimmed}${versionSuffix}/`;
}
