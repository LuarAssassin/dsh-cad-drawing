import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const PKG_DIR = path.resolve(import.meta.dirname, "..");

function main(): void {
  execFileSync("bun", ["run", "build"], { cwd: PKG_DIR, stdio: "inherit" });

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-miaotu-pack-"));
  try {
    const packOut = execFileSync(
      "npm",
      ["pack", "--silent", "--pack-destination", tempDir],
      { cwd: PKG_DIR, encoding: "utf8" },
    ).trim();
    const tarballName = packOut.split(/\r?\n/).at(-1)?.trim();
    if (!tarballName) {
      throw new Error("npm pack did not report a tarball filename.");
    }
    const tarballPath = path.join(tempDir, tarballName);
    execFileSync("tar", ["-xzf", tarballPath, "-C", tempDir], {
      stdio: "inherit",
    });

    const unpackedRoot = path.join(tempDir, "package");
    execFileSync(
      "node",
      [path.join(PKG_DIR, "scripts/check-package.mjs"), unpackedRoot],
      { cwd: PKG_DIR, stdio: "inherit" },
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main();
