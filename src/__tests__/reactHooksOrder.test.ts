import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const HOOK_NAME_RE = /^use[A-Z]/;

function collectTsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTsxFiles(fullPath, out);
    } else if (entry.name.endsWith('.tsx')) {
      out.push(fullPath);
    }
  }
  return out;
}

function getHookCallName(node: ts.CallExpression): string | null {
  if (ts.isIdentifier(node.expression)) return node.expression.text;
  if (ts.isPropertyAccessExpression(node.expression)) return node.expression.name.text;
  return null;
}

function containsReturnStatement(node: ts.Node): boolean {
  let found = false;
  function walk(current: ts.Node): void {
    if (found || ts.isFunctionLike(current)) return;
    if (ts.isReturnStatement(current)) {
      found = true;
      return;
    }
    ts.forEachChild(current, walk);
  }
  walk(node);
  return found;
}

function collectConditionalHookViolations(
  fnName: string,
  body: ts.ConciseBody | undefined,
  sf: ts.SourceFile,
  relFile: string,
  violations: string[],
): void {
  if (!body || !ts.isBlock(body)) return;

  let sawEarlyReturn = false;
  let returnLine = 0;

  function scanSubtree(node: ts.Node, reason: string): void {
    ts.forEachChild(node, (child) => {
      if (ts.isFunctionLike(child)) return;
      if (ts.isCallExpression(child)) {
        const hookName = getHookCallName(child);
        if (hookName && HOOK_NAME_RE.test(hookName)) {
          const line = sf.getLineAndCharacterOfPosition(child.getStart()).line + 1;
          violations.push(`${relFile}:${line} (${fnName}): ${hookName}() called ${reason}`);
        }
      }
      scanSubtree(child, reason);
    });
  }

  for (const stmt of body.statements) {
    if (sawEarlyReturn) {
      scanSubtree(stmt, `after return at line ${returnLine}`);
    }

    if (ts.isReturnStatement(stmt)) {
      sawEarlyReturn = true;
      returnLine = sf.getLineAndCharacterOfPosition(stmt.getStart()).line + 1;
    } else if (ts.isIfStatement(stmt)) {
      scanSubtree(stmt, 'inside if-statement');
      if (!sawEarlyReturn && containsReturnStatement(stmt)) {
        sawEarlyReturn = true;
        returnLine = sf.getLineAndCharacterOfPosition(stmt.getStart()).line + 1;
      }
    } else if (
      ts.isForStatement(stmt) ||
      ts.isForOfStatement(stmt) ||
      ts.isForInStatement(stmt) ||
      ts.isWhileStatement(stmt) ||
      ts.isDoStatement(stmt)
    ) {
      scanSubtree(stmt, 'inside loop');
    }
  }
}

describe('React Rules of Hooks', () => {
  it('never invokes hooks conditionally or after an early return in any component', () => {
    const srcDir = path.resolve(__dirname, '..');
    const files = collectTsxFiles(srcDir);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];

    for (const file of files) {
      const sourceText = fs.readFileSync(file, 'utf-8');
      const sf = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const relFile = path.relative(srcDir, file);

      function visit(node: ts.Node): void {
        if (ts.isFunctionDeclaration(node) && node.name && /^[A-Z]/.test(node.name.text)) {
          collectConditionalHookViolations(node.name.text, node.body, sf, relFile, violations);
        } else if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          /^[A-Z]/.test(node.name.text) &&
          node.initializer
        ) {
          let init: ts.Expression = node.initializer;
          if (ts.isCallExpression(init) && init.arguments[0]) {
            init = init.arguments[0];
          }
          if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
            collectConditionalHookViolations(node.name.text, init.body, sf, relFile, violations);
          }
        }
        ts.forEachChild(node, visit);
      }

      visit(sf);
    }

    expect(violations).toEqual([]);
  });
});
