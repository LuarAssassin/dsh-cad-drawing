import { posix } from "node:path";
import ts from "typescript";

export interface CapabilityViolation {
  offset: number;
  message: string;
}

const HOST_SUBDIRS = new Set([
  "bootstrap",
  "workspace",
  "kernel",
  "bridge",
  "exporters",
  "tools",
]);

const HOST_SUBDIR_FORBIDDEN_TARGETS: Record<string, ReadonlySet<string>> = {
  bootstrap: new Set(["workspace", "kernel", "bridge", "exporters", "tools"]),
  workspace: new Set(["bootstrap", "kernel", "bridge", "exporters", "tools"]),
  kernel: new Set(["bridge", "exporters", "tools"]),
  exporters: new Set(["bootstrap", "kernel", "bridge", "tools"]),
  bridge: new Set(["tools"]),
};

const CLIENT_SUBDIRS = new Set([
  "vector",
  "canvas",
  "viewer",
  "cards",
  "settings",
  "shell",
]);

const CLIENT_PEER_UI_DIRS = new Set(["viewer", "cards", "settings"]);

const FS_MODULES = new Set([
  "fs",
  "node:fs",
  "fs/promises",
  "node:fs/promises",
]);
const CHILD_PROCESS_MODULES = new Set(["child_process", "node:child_process"]);

const FS_WRITE_ALLOW_PREFIXES = [
  "src/host/workspace/",
  "src/host/bootstrap/",
  "src/host/exporters/",
];

const FS_READ_ONLY_APIS = new Set([
  "access",
  "accessSync",
  "constants",
  "createReadStream",
  "existsSync",
  "lstat",
  "lstatSync",
  "opendir",
  "opendirSync",
  "read",
  "readSync",
  "readdir",
  "readdirSync",
  "readFile",
  "readFileSync",
  "readlink",
  "readlinkSync",
  "realpath",
  "realpathSync",
  "stat",
  "statSync",
  "statfs",
  "statfsSync",
  "unwatchFile",
  "watch",
  "watchFile",
]);

function clientSubdirOf(file: string): string | null {
  if (!file.startsWith("src/client/")) return null;
  const rest = file.slice("src/client/".length);
  const slash = rest.indexOf("/");
  if (slash === -1) return null;
  return rest.slice(0, slash);
}

function hostSubdirOf(file: string): string | null {
  if (!file.startsWith("src/host/")) return null;
  const rest = file.slice("src/host/".length);
  const slash = rest.indexOf("/");
  if (slash === -1) return null;
  return rest.slice(0, slash);
}

export function checkDirectoryPlacement(
  rawFile: string,
  violations: CapabilityViolation[],
): void {
  const file = rawFile.replaceAll("\\", "/");
  if (file.startsWith("src/host/")) {
    const sub = hostSubdirOf(file);
    if (!sub || !HOST_SUBDIRS.has(sub)) {
      violations.push({
        offset: 0,
        message: `Directory violation in ${file}: src/host/ files must live under bootstrap/, workspace/, kernel/, bridge/, exporters/, or tools/.`,
      });
    }
    return;
  }
  if (file.startsWith("src/client/") && file !== "src/client/index.tsx") {
    const sub = clientSubdirOf(file);
    if (!sub || !CLIENT_SUBDIRS.has(sub)) {
      violations.push({
        offset: 0,
        message: `Directory violation in ${file}: src/client/ files (except index.tsx) must live under vector/, canvas/, viewer/, cards/, settings/, or shell/.`,
      });
    }
  }
}

export function checkSublayerAndCapabilityImport(
  rawFile: string,
  offset: number,
  specifier: string,
  isTypeOnly: boolean,
  violations: CapabilityViolation[],
): void {
  const file = rawFile.replaceAll("\\", "/");
  if (!file.startsWith("src/")) return;

  if (!isTypeOnly && CHILD_PROCESS_MODULES.has(specifier)) {
    const allowed =
      file.startsWith("src/host/kernel/") ||
      file === "src/host/bootstrap/desktop-app.ts";
    if (!allowed) {
      violations.push({
        offset,
        message: `Capability violation in ${file}: child_process is restricted to src/host/kernel/ and src/host/bootstrap/desktop-app.ts.`,
      });
    }
  }

  const fromHostSub = hostSubdirOf(file);
  if (fromHostSub && specifier.startsWith(".")) {
    const resolved = posix.normalize(
      posix.join(posix.dirname(file), specifier),
    );
    const targetHostSub = hostSubdirOf(resolved);
    const forbidden = HOST_SUBDIR_FORBIDDEN_TARGETS[fromHostSub];
    if (
      targetHostSub &&
      targetHostSub !== fromHostSub &&
      forbidden?.has(targetHostSub)
    ) {
      violations.push({
        offset,
        message: `Sub-layer violation in ${file}: src/host/${fromHostSub}/ cannot import upward/peer host domain "${targetHostSub}/" ("${specifier}").`,
      });
    }
  }

  const fromClientSub = clientSubdirOf(file);
  if (!fromClientSub) return;

  if (fromClientSub === "vector") {
    if (specifier.startsWith(".")) {
      const resolved = posix.normalize(
        posix.join(posix.dirname(file), specifier),
      );
      const ok =
        resolved === "src/client/vector" ||
        resolved.startsWith("src/client/vector/") ||
        resolved === "src/shared" ||
        resolved.startsWith("src/shared/");
      if (!ok) {
        violations.push({
          offset,
          message: `Sub-layer violation in ${file}: src/client/vector/ may only import src/client/vector/ or src/shared/ ("${specifier}" -> "${resolved}").`,
        });
      }
      return;
    }
    violations.push({
      offset,
      message: `Sub-layer violation in ${file}: src/client/vector/ must remain a pure WebGL2 engine without external "${specifier}".`,
    });
    return;
  }

  if (!specifier.startsWith(".")) return;
  const resolved = posix.normalize(posix.join(posix.dirname(file), specifier));
  if (resolved === "src/client/index.tsx" || resolved === "src/client/index") {
    violations.push({
      offset,
      message: `Sub-layer violation in ${file}: client modules must not import root entry src/client/index.tsx.`,
    });
    return;
  }
  const targetSub = clientSubdirOf(resolved);
  if (!targetSub || targetSub === fromClientSub) return;

  if (fromClientSub === "canvas" && CLIENT_PEER_UI_DIRS.has(targetSub)) {
    violations.push({
      offset,
      message: `Sub-layer violation in ${file}: src/client/canvas/ cannot import UI feature "${targetSub}/" ("${specifier}").`,
    });
    return;
  }

  if (CLIENT_PEER_UI_DIRS.has(fromClientSub)) {
    if (CLIENT_PEER_UI_DIRS.has(targetSub)) {
      violations.push({
        offset,
        message: `Sub-layer violation in ${file}: peer UI directories "${fromClientSub}/" and "${targetSub}/" must not cross-import ("${specifier}").`,
      });
      return;
    }
    if (
      (fromClientSub === "cards" || fromClientSub === "settings") &&
      (targetSub === "canvas" || targetSub === "vector")
    ) {
      violations.push({
        offset,
        message: `Sub-layer violation in ${file}: src/client/${fromClientSub}/ cannot import canvas/vector internals ("${specifier}").`,
      });
    }
  }
}

function isInTypePosition(node: ts.Node): boolean {
  let cur: ts.Node | undefined = node.parent;
  while (cur) {
    if (ts.isTypeNode(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

export function checkFsWriteCapabilities(
  rawFile: string,
  ast: ts.SourceFile,
  violations: CapabilityViolation[],
): void {
  const file = rawFile.replaceAll("\\", "/");
  if (!file.startsWith("src/")) return;
  const allowFsWrites = FS_WRITE_ALLOW_PREFIXES.some((prefix) =>
    file.startsWith(prefix),
  );
  const allowChildProcess =
    file.startsWith("src/host/kernel/") ||
    file === "src/host/bootstrap/desktop-app.ts";

  const fsNamespaces = new Set<string>();

  if (!allowFsWrites) {
    for (const stmt of ast.statements) {
      if (
        ts.isImportDeclaration(stmt) &&
        ts.isStringLiteralLike(stmt.moduleSpecifier) &&
        FS_MODULES.has(stmt.moduleSpecifier.text)
      ) {
        const clause = stmt.importClause;
        if (!clause || clause.isTypeOnly) continue;
        if (clause.name) {
          fsNamespaces.add(clause.name.text);
        }
        const bindings = clause.namedBindings;
        if (!bindings) continue;
        if (ts.isNamespaceImport(bindings)) {
          fsNamespaces.add(bindings.name.text);
        } else if (ts.isNamedImports(bindings)) {
          for (const el of bindings.elements) {
            if (el.isTypeOnly) continue;
            const imported = (el.propertyName ?? el.name).text;
            if (imported === "promises" || imported === "default") {
              fsNamespaces.add(el.name.text);
            } else if (!FS_READ_ONLY_APIS.has(imported)) {
              violations.push({
                offset: el.getStart(ast),
                message: `Capability violation in ${file}: fs write/mutation API "${imported}" is restricted to src/host/{workspace,bootstrap,exporters}/.`,
              });
            }
          }
        }
      } else if (
        ts.isExportDeclaration(stmt) &&
        !stmt.isTypeOnly &&
        stmt.moduleSpecifier &&
        ts.isStringLiteralLike(stmt.moduleSpecifier) &&
        FS_MODULES.has(stmt.moduleSpecifier.text)
      ) {
        violations.push({
          offset: stmt.getStart(ast),
          message: `Capability violation in ${file}: re-exporting fs from read-only module is forbidden.`,
        });
      }
    }
  }

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const isDynImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire =
        ts.isIdentifier(node.expression) && node.expression.text === "require";
      if ((isDynImport || isRequire) && node.arguments.length > 0) {
        const first = node.arguments[0];
        if (first && ts.isStringLiteralLike(first)) {
          if (!allowFsWrites && FS_MODULES.has(first.text)) {
            violations.push({
              offset: node.getStart(ast),
              message: `Capability violation in ${file}: dynamic/require fs load is restricted to src/host/{workspace,bootstrap,exporters}/.`,
            });
          }
          if (!allowChildProcess && CHILD_PROCESS_MODULES.has(first.text)) {
            violations.push({
              offset: node.getStart(ast),
              message: `Capability violation in ${file}: child_process is restricted to src/host/kernel/ and src/host/bootstrap/desktop-app.ts.`,
            });
          }
        }
      }
    }

    if (
      fsNamespaces.size > 0 &&
      ts.isIdentifier(node) &&
      fsNamespaces.has(node.text)
    ) {
      const parent = node.parent;
      const isDecl =
        ts.isImportClause(parent) ||
        ts.isNamespaceImport(parent) ||
        ts.isImportSpecifier(parent);
      const isMemberName =
        (ts.isPropertyAccessExpression(parent) ||
          ts.isPropertyAssignment(parent) ||
          ts.isPropertySignature(parent) ||
          ts.isMethodDeclaration(parent) ||
          ts.isMethodSignature(parent)) &&
        parent.name === node;
      if (!isDecl && !isMemberName && !isInTypePosition(node)) {
        if (
          ts.isPropertyAccessExpression(parent) &&
          parent.expression === node
        ) {
          const prop = parent.name.text;
          if (prop === "promises") {
            const outer = parent.parent;
            if (
              ts.isPropertyAccessExpression(outer) &&
              outer.expression === parent
            ) {
              const subProp = outer.name.text;
              if (!FS_READ_ONLY_APIS.has(subProp)) {
                violations.push({
                  offset: outer.name.getStart(ast),
                  message: `Capability violation in ${file}: fs.promises.${subProp} write/mutation API is restricted to src/host/{workspace,bootstrap,exporters}/.`,
                });
              }
            } else {
              violations.push({
                offset: parent.getStart(ast),
                message: `Capability violation in ${file}: bare fs.promises reference is restricted to src/host/{workspace,bootstrap,exporters}/.`,
              });
            }
          } else if (!FS_READ_ONLY_APIS.has(prop)) {
            violations.push({
              offset: parent.name.getStart(ast),
              message: `Capability violation in ${file}: fs.${prop} write/mutation API is restricted to src/host/{workspace,bootstrap,exporters}/.`,
            });
          }
        } else {
          violations.push({
            offset: node.getStart(ast),
            message: `Capability violation in ${file}: bare or destructured fs namespace is restricted to src/host/{workspace,bootstrap,exporters}/.`,
          });
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(ast);
}
