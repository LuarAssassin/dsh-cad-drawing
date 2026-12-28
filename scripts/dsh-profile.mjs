import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

function resolveDshRoot(arg) {
  if (arg) return path.resolve(arg);
  const whichCmd = process.platform === "win32" ? "where" : "which";
  const binPath = execFileSync(whichCmd, ["dsh"], { encoding: "utf8" })
    .trim()
    .split(/\r?\n/)[0];
  assert.ok(binPath, "Could not locate dsh binary in PATH");
  const realBin = fs.realpathSync(binPath);
  return path.resolve(path.dirname(realBin), "..");
}

export function installProfile(env, tarball, root) {
  const dshRoot = resolveDshRoot(root);
  const dshBin = path.join(dshRoot, "lib", "bin.js");
  assert.ok(fs.existsSync(dshBin), `Missing dsh bin at ${dshBin}`);
  execFileSync(
    process.execPath,
    [dshBin, "plugin", "--profile", "web", "add", path.resolve(tarball)],
    { env, stdio: "inherit" },
  );
  return { dshBin, dshRoot };
}
