import { extname } from "node:path";
import ts from "typescript";
import { readSource } from "./files.ts";
import { report } from "./report.ts";

const scriptPattern = /\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/;
const limitedPattern = /\.(?:ts|tsx|js|mjs|cjs|css)$/;
const MAX_LINES = 400;
const TS_SUPPRESS_RE = /@ts-(?:ignore|nocheck|expect-error)/;
const SKIP_IDENTIFIERS = new Set([
  "xit",
  "xtest",
  "xdescribe",
  "fit",
  "fdescribe",
]);
const SKIP_PROPS_RE = /^(?:skip|skipIf|only)$/;

export interface SourceViolation {
  offset: number;
  message: string;
}

function checkLayerImport(
  file: string,
  offset: number,
  specifier: string,
  violations: SourceViolation[],
): void {
  if (file.startsWith("src/shared/")) {
    if (
      specifier.startsWith("node:") ||
      specifier.includes("/host/") ||
      specifier.includes("/client/") ||
      specifier.startsWith("@deepseek-ai/")
    ) {
      violations.push({
        offset,
        message: `Layer violation in ${file}: forbidden import "${specifier}"`,
      });
    }
    return;
  }

  if (file.startsWith("src/host/")) {
    if (
      specifier.includes("/client/") ||
      specifier.startsWith("@deepseek-ai/")
    ) {
      violations.push({
        offset,
        message: `Layer violation in ${file}: forbidden import "${specifier}"`,
      });
    }
    return;
  }

  if (file.startsWith("src/client/")) {
    if (specifier.startsWith("node:") || specifier.includes("/host/")) {
      violations.push({
        offset,
        message: `Layer violation in ${file}: client cannot import "${specifier}"`,
      });
    }
    if (
      specifier.startsWith("@deepseek-ai/") &&
      specifier !== "@deepseek-ai/dsh-client-ui-primitives/client"
    ) {
      violations.push({
        offset,
        message: `Client external violation in ${file}: disallowed "@deepseek-ai/*" import "${specifier}"`,
      });
    }
  }
}

function checkLineCount(source: string, violations: SourceViolation[]): void {
  const lines =
    source.split("\n").length - Number(source === "" || source.endsWith("\n"));
  if (lines <= MAX_LINES) return;
  const offset = source.split("\n", MAX_LINES).join("\n").length + 1;
  violations.push({
    offset,
    message: `File has ${lines} lines (limit: ${MAX_LINES}). Split by responsibility.`,
  });
}

function checkTs(
  file: string,
  source: string,
  ast: ts.SourceFile,
  violations: SourceViolation[],
): void {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ast.languageVariant,
    source,
  );

  function scanTrivia(start: number, end: number): void {
    scanner.setTextPos(start);
    for (
      let token = scanner.scan();
      scanner.getTokenPos() < end;
      token = scanner.scan()
    ) {
      if (
        token === ts.SyntaxKind.SingleLineCommentTrivia ||
        token === ts.SyntaxKind.MultiLineCommentTrivia
      ) {
        const text = scanner.getTokenText();
        const message = TS_SUPPRESS_RE.test(text)
          ? "Remove TypeScript suppression directive."
          : "Remove source comment and document design notes in docs/.";
        violations.push({ offset: scanner.getTokenPos(), message });
      }
    }
  }

  function scanTokens(node: ts.Node): void {
    const children = node.getChildren(ast);
    if (children.length > 0) {
      for (const child of children) scanTokens(child);
    } else {
      const start = node.getStart(ast);
      if (node.pos < start) scanTrivia(node.pos, start);
    }
  }

  function visitNode(node: ts.Node): void {
    const offset = node.getStart(ast);
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      violations.push({
        offset,
        message: "Forbidden any type; use concrete types or unknown.",
      });
    }
    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
      let expr: ts.Expression = node.expression;
      while (ts.isParenthesizedExpression(expr)) expr = expr.expression;
      if (ts.isAsExpression(expr) || ts.isTypeAssertionExpression(expr)) {
        let typeNode: ts.TypeNode = expr.type;
        while (ts.isParenthesizedTypeNode(typeNode)) typeNode = typeNode.type;
        if (typeNode.kind === ts.SyntaxKind.UnknownKeyword) {
          violations.push({
            offset,
            message: "Forbidden double assertion through unknown.",
          });
        }
      }
    }
    if (ts.isIdentifier(node) && SKIP_IDENTIFIERS.has(node.text)) {
      violations.push({
        offset,
        message: "Remove skipped/focused test helper.",
      });
    }
    if (
      (ts.isPropertyAccessExpression(node) &&
        SKIP_PROPS_RE.test(node.name.text)) ||
      (ts.isElementAccessExpression(node) &&
        ts.isStringLiteralLike(node.argumentExpression) &&
        SKIP_PROPS_RE.test(node.argumentExpression.text))
    ) {
      violations.push({
        offset,
        message: "Remove test skip/only modifier.",
      });
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "inject" &&
      node.initializer &&
      (ts.isObjectLiteralExpression(node.initializer) ||
        (ts.isAsExpression(node.initializer) &&
          ts.isObjectLiteralExpression(node.initializer.expression)))
    ) {
      violations.push({
        offset,
        message:
          "Cordis inject must be a string array, never an object literal such as { optional: [...] }.",
      });
    }
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (spec && ts.isStringLiteralLike(spec)) {
        checkLayerImport(file, spec.getStart(ast), spec.text, violations);
      }
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const first = node.arguments[0];
      if (first && ts.isStringLiteralLike(first)) {
        checkLayerImport(file, first.getStart(ast), first.text, violations);
      }
    }

    ts.forEachChild(node, visitNode);
  }

  scanTokens(ast);
  visitNode(ast);
}

function checkCss(source: string, violations: SourceViolation[]): void {
  const index = source.search(/\/\*|^\s*\/\//m);
  if (index !== -1) {
    violations.push({
      offset: index,
      message: "Remove CSS comment and document notes in docs/.",
    });
  }
}

export function inspectSource(file: string, source: string): SourceViolation[] {
  const violations: SourceViolation[] = [];
  if (!limitedPattern.test(file) && !scriptPattern.test(file)) {
    return violations;
  }
  checkLineCount(source, violations);
  if (scriptPattern.test(file)) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    checkTs(file, source, ast, violations);
  }
  if (extname(file) === ".css") {
    checkCss(source, violations);
  }
  return violations;
}

export function checkSource(file: string): void {
  if (!limitedPattern.test(file) && !scriptPattern.test(file)) return;
  const source = readSource(file);
  for (const violation of inspectSource(file, source)) {
    report(file, source, violation.offset, violation.message);
  }
}
