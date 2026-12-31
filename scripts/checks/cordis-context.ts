import ts from "typescript";

export interface CordisViolation {
  offset: number;
  message: string;
}

const CORDIS_BUILTIN_CTX_PROPS = new Set([
  "get",
  "set",
  "provide",
  "accessor",
  "mixin",
  "runtime",
  "effect",
  "inject",
  "plugin",
  "on",
  "once",
  "parallel",
  "emit",
  "serial",
  "bail",
  "waterfall",
  "reflect",
  "fiber",
  "registry",
  "events",
]);

const CORDIS_CTX_ALLOWED_READS: Record<string, ReadonlySet<string>> = {
  DshClientContext: new Set([
    ...CORDIS_BUILTIN_CTX_PROPS,
    "remote",
    "slots",
    "locale",
  ]),
  DshPluginContext: new Set([...CORDIS_BUILTIN_CTX_PROPS, "dshHomePath"]),
};

function isInTypePosition(node: ts.Node): boolean {
  let cur: ts.Node | undefined = node.parent;
  while (cur) {
    if (ts.isTypeNode(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

function contextTypeName(typeNode: ts.TypeNode | undefined): string | null {
  if (!typeNode) return null;
  if (ts.isTypeReferenceNode(typeNode) && ts.isIdentifier(typeNode.typeName)) {
    const name = typeNode.typeName.text;
    return name in CORDIS_CTX_ALLOWED_READS ? name : null;
  }
  if (ts.isUnionTypeNode(typeNode)) {
    for (const member of typeNode.types) {
      const found = contextTypeName(member);
      if (found) return found;
    }
  }
  return null;
}

export function checkCordisContextAccess(
  rawFile: string,
  ast: ts.SourceFile,
  violations: CordisViolation[],
): void {
  const file = rawFile.replaceAll("\\", "/");
  if (!file.startsWith("src/")) return;

  function scanScope(
    scopeNode: ts.Node,
    bindings: ReadonlyMap<string, ReadonlySet<string>>,
  ): void {
    ts.forEachChild(scopeNode, (child) => {
      if (
        ts.isFunctionLike(child) &&
        "parameters" in child &&
        child.parameters.length > 0
      ) {
        const nextBindings = new Map(bindings);
        for (const param of child.parameters) {
          if (!ts.isIdentifier(param.name)) continue;
          const ctxKind = contextTypeName(param.type);
          if (ctxKind) {
            nextBindings.set(
              param.name.text,
              CORDIS_CTX_ALLOWED_READS[ctxKind]!,
            );
          } else if (nextBindings.has(param.name.text)) {
            nextBindings.delete(param.name.text);
          }
        }
        scanScope(child, nextBindings);
        return;
      }

      if (
        bindings.size > 0 &&
        ts.isPropertyAccessExpression(child) &&
        ts.isIdentifier(child.expression) &&
        !isInTypePosition(child)
      ) {
        const allowed = bindings.get(child.expression.text);
        if (allowed) {
          const parent = child.parent;
          const isWriteOrDelete =
            (ts.isBinaryExpression(parent) &&
              parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
              parent.left === child) ||
            ts.isDeleteExpression(parent);
          const prop = child.name.text;
          if (!isWriteOrDelete && !allowed.has(prop)) {
            violations.push({
              offset: child.name.getStart(ast),
              message: `Cordis inject violation in ${file}: direct property read "${child.expression.text}.${prop}" will throw without inject in Cordis; read optional services via ctx.get() helper.`,
            });
          }
        }
      }

      scanScope(child, bindings);
    });
  }

  scanScope(ast, new Map());
}
