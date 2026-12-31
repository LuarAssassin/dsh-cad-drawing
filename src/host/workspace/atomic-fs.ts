import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { isCadDrawingPath } from "../../shared/file-resource.ts";
import { MiaotuPluginError } from "../../shared/types.ts";

let tempSeq = 0;

export function sha256Hex(input: Buffer | string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function isInsideDir(childAbs: string, parentAbs: string): boolean {
  const rel = path.relative(parentAbs, childAbs);
  return (
    rel.length === 0 ||
    (!rel.startsWith("..") &&
      !path.isAbsolute(rel) &&
      !path.win32.isAbsolute(rel))
  );
}

export function isWritableBaseDir(dirPath: string): boolean {
  try {
    if (!fs.existsSync(dirPath)) return false;
    const stat = fs.statSync(dirPath);
    if (!stat.isDirectory()) return false;
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function isSafeRenderRelPath(relPath: string): boolean {
  return (
    typeof relPath === "string" &&
    !relPath.includes("..") &&
    /^renders\/[\w\u3400-\u9FFF.-]+\.png$/u.test(relPath)
  );
}

export function safeRemoveRenderCacheFile(
  storeDir: string,
  relPath: string,
): void {
  if (!isSafeRenderRelPath(relPath)) return;
  const resolvedStore = path.resolve(storeDir);
  const rendersDir = path.join(resolvedStore, "renders");
  const target = path.resolve(resolvedStore, relPath);
  if (path.dirname(target) !== rendersDir) return;
  try {
    if (
      fs.existsSync(rendersDir) &&
      fs.lstatSync(rendersDir).isSymbolicLink()
    ) {
      return;
    }
    if (!fs.existsSync(target)) return;
    const st = fs.lstatSync(target);
    if (!st.isFile() || st.isSymbolicLink()) return;
    fs.rmSync(target, { force: true });
  } catch {}
}

export function assertSafeDeliverableOutPath(
  rawOutPath: string,
  sourceDrawingPath?: string | null,
): string {
  const resolvedOut = path.resolve(rawOutPath);
  if (isCadDrawingPath(resolvedOut)) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      `Deliverable output path cannot overwrite a CAD drawing file (.dwg/.dxf/.ncad): ${resolvedOut}`,
    );
  }
  const normPosix = resolvedOut.replaceAll("\\", "/");
  if (normPosix.includes("/.dsh-cad/backups/")) {
    throw new MiaotuPluginError(
      "INVALID_ARGS",
      `Deliverable output path cannot target protected .dsh-cad/backups/: ${resolvedOut}`,
    );
  }
  if (sourceDrawingPath) {
    const resolvedSrc = path.resolve(sourceDrawingPath);
    if (resolvedOut === resolvedSrc) {
      throw new MiaotuPluginError(
        "INVALID_ARGS",
        `Deliverable output path cannot overwrite source drawing: ${resolvedSrc}`,
      );
    }
    try {
      if (fs.existsSync(resolvedOut) && fs.existsSync(resolvedSrc)) {
        if (fs.realpathSync(resolvedOut) === fs.realpathSync(resolvedSrc)) {
          throw new MiaotuPluginError(
            "INVALID_ARGS",
            `Deliverable output path aliases source drawing: ${resolvedSrc}`,
          );
        }
      }
    } catch (err) {
      if (err instanceof MiaotuPluginError) throw err;
    }
  }
  return resolvedOut;
}

export async function withEphemeralFilePath<T>(
  prefix: string,
  fileName: string,
  run: (filePath: string) => Promise<T>,
): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `dsh-cad-${prefix}-`));
  const filePath = path.join(dir, fileName);
  try {
    return await run(filePath);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function withEphemeralJsonFile<T>(
  prefix: string,
  payload: unknown,
  run: (jsonFilePath: string) => Promise<T>,
): Promise<T> {
  return withEphemeralFilePath(prefix, `${prefix}.json`, async (filePath) => {
    fs.writeFileSync(filePath, JSON.stringify(payload), "utf8");
    return run(filePath);
  });
}

export function atomicWriteFileSync(
  targetPath: string,
  data: Buffer | string,
  mode?: number,
): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  tempSeq += 1;
  const tempPath = `${targetPath}.tmp-${process.pid}-${tempSeq}`;
  try {
    if (typeof data === "string") {
      fs.writeFileSync(tempPath, data, "utf8");
    } else {
      fs.writeFileSync(tempPath, data);
    }
    if (mode !== undefined && process.platform !== "win32") {
      fs.chmodSync(tempPath, mode);
    }
    if (
      mode !== undefined &&
      fs.existsSync(targetPath) &&
      process.platform !== "win32"
    ) {
      fs.chmodSync(targetPath, 0o644);
    }
    fs.renameSync(tempPath, targetPath);
    if (mode !== undefined && process.platform !== "win32") {
      fs.chmodSync(targetPath, mode);
    }
  } catch (err) {
    fs.rmSync(tempPath, { force: true });
    throw err;
  }
}
