import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { zhTranslations } from "../src/lib/i18n";

const SRC_ROOT = path.resolve(process.cwd(), "src");
const SHARED_ROOT = path.resolve(process.cwd(), "../shared/src");

function collectSourceFiles(dir: string): string[] {
  const entries: string[] = [];
  if (!fs.existsSync(dir)) return entries;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      entries.push(...collectSourceFiles(full));
    } else if (
      entry.isFile() &&
      (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))
    ) {
      entries.push(full);
    }
  }
  return entries;
}

interface VarDeclaration {
  expr: ts.Expression;
  sf: ts.SourceFile;
}

interface FuncDeclaration {
  fn: ts.FunctionLikeDeclaration;
  sf: ts.SourceFile;
}

interface ExtractionResult {
  keys: string[];
  dynamicKeys: string[];
  ternaryCalls: number;
  translateErrorCalls: number;
  errorMessageFallbacks: number;
  unresolved: Array<{ file: string; line: number; expr: string }>;
}

function unwrap(expr: ts.Expression): ts.Expression {
  let current: ts.Expression = expr;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    (typeof ts.isSatisfiesExpression === "function" &&
      ts.isSatisfiesExpression(current))
  ) {
    current = (current as ts.ParenthesizedExpression).expression;
  }
  return current;
}

function hasExportModifier(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return Boolean(
    modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
  );
}

function patternContainsName(pattern: ts.BindingName, name: string): boolean {
  if (ts.isIdentifier(pattern)) return pattern.text === name;
  if (
    ts.isArrayBindingPattern(pattern) ||
    ts.isObjectBindingPattern(pattern)
  ) {
    return pattern.elements.some(
      (element) =>
        !ts.isOmittedExpression(element) &&
        element.name !== undefined &&
        patternContainsName(element.name, name),
    );
  }
  return false;
}

function patternIndex(pattern: ts.BindingName, name: string): number {
  if (!ts.isArrayBindingPattern(pattern)) return -1;
  return pattern.elements.findIndex(
    (element) =>
      !ts.isOmittedExpression(element) &&
      patternContainsName(element.name, name),
  );
}

function collectStrings(
  nodes: ts.Node[],
  sf: ts.SourceFile,
  resolver: Resolver,
  seen: Set<string> = new Set(),
): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    const u = unwrap(node as ts.Expression);
    const key = `${sf.fileName}:${u.pos}:${u.end}`;
    if (ts.isStringLiteral(u) || ts.isNoSubstitutionTemplateLiteral(u)) {
      out.push(u.text);
    } else if (ts.isObjectLiteralExpression(u)) {
      for (const prop of u.properties) {
        if (ts.isPropertyAssignment(prop)) {
          out.push(
            ...collectStrings(
              resolver.resolveValues(prop.initializer, sf, seen),
              sf,
              resolver,
              seen,
            ),
          );
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          out.push(
            ...collectStrings(
              resolver.resolveValues(prop.name, sf, seen),
              sf,
              resolver,
              seen,
            ),
          );
        }
      }
    } else if (ts.isArrayLiteralExpression(u)) {
      for (const element of u.elements) {
        out.push(
          ...collectStrings(
            resolver.resolveValues(element, sf, seen),
            sf,
            resolver,
            seen,
          ),
        );
      }
    } else if (!seen.has(key)) {
      const nextSeen = new Set(seen);
      nextSeen.add(key);
      const resolved = resolver.resolveValues(u, sf, nextSeen);
      const changed = resolved.some((item) => unwrap(item) !== u);
      if (changed) {
        out.push(...collectStrings(resolved, sf, resolver, nextSeen));
      }
    }
  }
  return out;
}

class Resolver {
  private readonly fileVars = new Map<string, Map<string, VarDeclaration>>();
  private readonly fileFuncs = new Map<string, Map<string, FuncDeclaration>>();
  private readonly exportedVars = new Map<string, VarDeclaration>();
  private readonly exportedFuncs = new Map<string, FuncDeclaration>();
  readonly files = new Map<string, ts.SourceFile>();

  constructor(files: string[]) {
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      const kind = file.endsWith(".tsx")
        ? ts.ScriptKind.TSX
        : ts.ScriptKind.TS;
      const sf = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
        kind,
      );
      this.files.set(file, sf);
      const vars = new Map<string, VarDeclaration>();
      const funcs = new Map<string, FuncDeclaration>();
      const visit = (node: ts.Node) => {
        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.initializer
        ) {
          const decl = { expr: node.initializer, sf };
          vars.set(node.name.text, decl);
          if (
            node.parent &&
            ts.isVariableDeclarationList(node.parent) &&
            node.parent.parent &&
            ts.isVariableStatement(node.parent.parent) &&
            hasExportModifier(node.parent.parent)
          ) {
            this.exportedVars.set(node.name.text, decl);
          }
        }
        if (
          (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) &&
          node.name &&
          node.body
        ) {
          const decl = { fn: node, sf };
          funcs.set(node.name.text, decl);
          if (ts.isFunctionDeclaration(node) && hasExportModifier(node)) {
            this.exportedFuncs.set(node.name.text, decl);
          }
        }
        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.initializer &&
          (ts.isArrowFunction(node.initializer) ||
            ts.isFunctionExpression(node.initializer))
        ) {
          const decl = { fn: node.initializer, sf };
          funcs.set(node.name.text, decl);
          if (
            node.parent &&
            ts.isVariableDeclarationList(node.parent) &&
            node.parent.parent &&
            ts.isVariableStatement(node.parent.parent) &&
            hasExportModifier(node.parent.parent)
          ) {
            this.exportedFuncs.set(node.name.text, decl);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
      this.fileVars.set(file, vars);
      this.fileFuncs.set(file, funcs);
    }
  }

  private lookupVar(name: string, sf: ts.SourceFile): VarDeclaration | null {
    return (
      this.fileVars.get(sf.fileName)?.get(name) ??
      this.exportedVars.get(name) ??
      null
    );
  }

  private lookupFunc(name: string, sf: ts.SourceFile): FuncDeclaration | null {
    return (
      this.fileFuncs.get(sf.fileName)?.get(name) ??
      this.exportedFuncs.get(name) ??
      null
    );
  }

  private findIterationForParam(
    name: string,
    anchor: ts.Node,
  ): {
    iterable: ts.Expression;
    pattern: ts.BindingName;
    index: number;
  } | null {
    let current: ts.Node | undefined = anchor;
    while (current) {
      if (
        ts.isArrowFunction(current) ||
        ts.isFunctionExpression(current) ||
        ts.isFunctionDeclaration(current)
      ) {
        const param = current.parameters.find((item) =>
          patternContainsName(item.name, name),
        );
        if (param && current.parent && ts.isCallExpression(current.parent)) {
          const callee = current.parent.expression;
          if (
            ts.isPropertyAccessExpression(callee) &&
            ["map", "forEach", "filter", "flatMap"].includes(callee.name.text)
          ) {
            return {
              iterable: callee.expression,
              pattern: param.name,
              index: patternIndex(param.name, name),
            };
          }
        }
      }
      if (ts.isForOfStatement(current)) {
        const initializer = current.initializer;
        if (ts.isVariableDeclarationList(initializer)) {
          const decl = initializer.declarations[0];
          if (decl && patternContainsName(decl.name, name)) {
            return {
              iterable: current.expression,
              pattern: decl.name,
              index: patternIndex(decl.name, name),
            };
          }
        }
      }
      current = current.parent;
    }
    return null;
  }

  private findCallSiteArguments(
    sf: ts.SourceFile,
    fnName: string,
    argIndex: number,
  ): ts.Expression[] {
    const out: ts.Expression[] = [];
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === fnName
      ) {
        const arg = node.arguments[argIndex];
        if (arg) out.push(arg);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
  }

  private findFunctionParamArguments(
    name: string,
    anchor: ts.Node,
  ): ts.Expression[] {
    let current: ts.Node | undefined = anchor;
    while (current) {
      if (
        ts.isArrowFunction(current) ||
        ts.isFunctionExpression(current) ||
        ts.isFunctionDeclaration(current)
      ) {
        const index = current.parameters.findIndex((param) =>
          patternContainsName(param.name, name),
        );
        if (index !== -1) {
          let fnName: string | null = null;
          if (ts.isFunctionDeclaration(current) && current.name) {
            fnName = current.name.text;
          } else if (
            current.parent &&
            ts.isVariableDeclaration(current.parent) &&
            ts.isIdentifier(current.parent.name)
          ) {
            fnName = current.parent.name.text;
          }
          if (fnName) {
            return this.findCallSiteArguments(
              anchor.getSourceFile(),
              fnName,
              index,
            );
          }
        }
      }
      current = current.parent;
    }
    return [];
  }

  private objectPropertyValues(
    objectLiteral: ts.ObjectLiteralExpression,
    propertyName: string,
    sf: ts.SourceFile,
    seen: Set<string>,
  ): ts.Expression[] {
    const out: ts.Expression[] = [];
    for (const prop of objectLiteral.properties) {
      if (
        ts.isPropertyAssignment(prop) &&
        ((ts.isIdentifier(prop.name) && prop.name.text === propertyName) ||
          (ts.isStringLiteral(prop.name) && prop.name.text === propertyName))
      ) {
        out.push(...this.resolveValues(prop.initializer, sf, seen));
      }
      if (
        ts.isShorthandPropertyAssignment(prop) &&
        prop.name.text === propertyName
      ) {
        out.push(...this.resolveValues(prop.name, sf, seen));
      }
    }
    return out;
  }

  private returnExpressions(fn: ts.FunctionLikeDeclaration): ts.Expression[] {
    const out: ts.Expression[] = [];
    const visit = (node: ts.Node) => {
      if (node !== fn && ts.isFunctionLike(node)) return;
      if (ts.isReturnStatement(node) && node.expression) {
        out.push(node.expression);
      }
      ts.forEachChild(node, visit);
    };
    if (fn.body) visit(fn.body);
    return out;
  }

  private iterableElements(
    iterable: ts.Expression,
    sf: ts.SourceFile,
    seen: Set<string>,
  ): ts.Expression[] {
    const values = this.resolveValues(iterable, sf, seen);
    const out: ts.Expression[] = [];
    for (const value of values) {
      const u = unwrap(value);
      if (ts.isArrayLiteralExpression(u)) {
        for (const element of u.elements) {
          out.push(...this.resolveValues(element, sf, seen));
        }
      } else {
        out.push(u);
      }
    }
    return out;
  }

  resolveValues(
    input: ts.Expression,
    sf: ts.SourceFile,
    seen: Set<string> = new Set(),
  ): ts.Expression[] {
    const expr = unwrap(input);
    const key = `${sf.fileName}:${expr.pos}:${expr.end}`;
    if (seen.has(key)) return [];
    const nextSeen = new Set(seen);
    nextSeen.add(key);

    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
      return [expr];
    }
    if (
      ts.isNumericLiteral(expr) ||
      expr.kind === ts.SyntaxKind.TrueKeyword ||
      expr.kind === ts.SyntaxKind.FalseKeyword
    ) {
      return [];
    }
    if (ts.isTemplateExpression(expr)) {
      return expr.templateSpans.length === 0 ? [expr] : [];
    }
    if (ts.isConditionalExpression(expr)) {
      return [
        ...this.resolveValues(expr.whenTrue, sf, nextSeen),
        ...this.resolveValues(expr.whenFalse, sf, nextSeen),
      ];
    }
    if (ts.isBinaryExpression(expr)) {
      const operator = expr.operatorToken.kind;
      if (
        operator === ts.SyntaxKind.QuestionQuestionToken ||
        operator === ts.SyntaxKind.BarBarToken
      ) {
        return [
          ...this.resolveValues(expr.left, sf, nextSeen),
          ...this.resolveValues(expr.right, sf, nextSeen),
        ];
      }
      return [];
    }
    if (ts.isPropertyAccessExpression(expr)) {
      const bases = this.resolveValues(expr.expression, sf, nextSeen);
      const propertyName = expr.name.text;
      const out: ts.Expression[] = [];
      for (const base of bases) {
        const u = unwrap(base);
        if (ts.isObjectLiteralExpression(u)) {
          out.push(
            ...this.objectPropertyValues(u, propertyName, sf, nextSeen),
          );
        } else if (ts.isCallExpression(u)) {
          for (const returned of this.resolveValues(u, sf, nextSeen)) {
            const ru = unwrap(returned);
            if (ts.isObjectLiteralExpression(ru)) {
              out.push(
                ...this.objectPropertyValues(ru, propertyName, sf, nextSeen),
              );
            }
          }
        } else if (ts.isArrayLiteralExpression(u)) {
          for (const element of u.elements) {
            for (const value of this.resolveValues(element, sf, nextSeen)) {
              const vu = unwrap(value);
              if (ts.isObjectLiteralExpression(vu)) {
                out.push(
                  ...this.objectPropertyValues(
                    vu,
                    propertyName,
                    sf,
                    nextSeen,
                  ),
                );
              }
            }
          }
        }
      }
      return out;
    }
    if (ts.isElementAccessExpression(expr)) {
      const bases = this.resolveValues(expr.expression, sf, nextSeen);
      const out: ts.Expression[] = [];
      for (const base of bases) {
        const u = unwrap(base);
        if (ts.isObjectLiteralExpression(u)) {
          for (const prop of u.properties) {
            if (ts.isPropertyAssignment(prop)) {
              out.push(
                ...this.resolveValues(prop.initializer, sf, nextSeen),
              );
            } else if (ts.isShorthandPropertyAssignment(prop)) {
              out.push(...this.resolveValues(prop.name, sf, nextSeen));
            }
          }
        } else if (ts.isArrayLiteralExpression(u)) {
          for (const element of u.elements) {
            out.push(...this.resolveValues(element, sf, nextSeen));
          }
        }
      }
      return out;
    }
    if (ts.isCallExpression(expr)) {
      if (ts.isPropertyAccessExpression(expr.expression)) {
        const method = expr.expression.name.text;
        if (
          ["map", "filter", "forEach", "flatMap", "slice", "sort"].includes(
            method,
          )
        ) {
          return this.resolveValues(
            expr.expression.expression,
            sf,
            nextSeen,
          );
        }
      }
      if (ts.isIdentifier(expr.expression)) {
        const fnInfo = this.lookupFunc(expr.expression.text, sf);
        if (fnInfo) return this.returnExpressions(fnInfo.fn);
        const variable = this.lookupVar(expr.expression.text, sf);
        const initial = variable ? unwrap(variable.expr) : null;
        if (initial && ts.isIdentifier(initial)) {
          const aliased = this.lookupFunc(initial.text, variable!.sf);
          if (aliased) return this.returnExpressions(aliased.fn);
        }
      }
      return [];
    }
    if (ts.isIdentifier(expr)) {
      const iteration = this.findIterationForParam(expr.text, expr);
      if (iteration) {
        const elements = this.iterableElements(
          iteration.iterable,
          sf,
          nextSeen,
        );
        if (iteration.index >= 0) {
          const out: ts.Expression[] = [];
          for (const element of elements) {
            const u = unwrap(element);
            if (ts.isArrayLiteralExpression(u)) {
              const item = u.elements[iteration.index];
              if (item) out.push(...this.resolveValues(item, sf, nextSeen));
            }
          }
          return out;
        }
        return elements;
      }
      const callArgs = this.findFunctionParamArguments(expr.text, expr);
      if (callArgs.length > 0) {
        return callArgs.flatMap((arg) =>
          this.resolveValues(arg, sf, nextSeen),
        );
      }
      const variable = this.lookupVar(expr.text, sf);
      if (variable) {
        return this.resolveValues(variable.expr, variable.sf, nextSeen);
      }
      return [];
    }
    if (
      ts.isObjectLiteralExpression(expr) ||
      ts.isArrayLiteralExpression(expr)
    ) {
      return [expr];
    }
    return [];
  }
}

function extractTranslationUsage(): ExtractionResult {
  const scanFiles = collectSourceFiles(SRC_ROOT);
  const valueFiles = [...scanFiles, ...collectSourceFiles(SHARED_ROOT)];
  const resolver = new Resolver(valueFiles);
  const keys: string[] = [];
  const dynamicKeys: string[] = [];
  const unresolved: ExtractionResult["unresolved"] = [];
  let ternaryCalls = 0;
  let translateErrorCalls = 0;
  let errorMessageFallbacks = 0;

  for (const file of scanFiles) {
    const sf = resolver.files.get(file);
    if (!sf) continue;
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        let name: string | null = null;
        if (ts.isIdentifier(callee)) name = callee.text;
        else if (ts.isPropertyAccessExpression(callee)) name = callee.name.text;
        const keyArgIndex =
          name === "t" || name === "tr" || name === "translateError"
            ? 0
            : name === "errorMessage"
              ? 1
              : null;
        if (keyArgIndex !== null) {
          const arg = node.arguments[keyArgIndex];
          const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          if (!arg && name !== "errorMessage") {
            unresolved.push({ file: path.relative(SRC_ROOT, file), line, expr: "MISSING" });
          } else if (arg) {
            const unwrapped = unwrap(arg);
            const isLiteral =
              ts.isStringLiteral(unwrapped) ||
              ts.isNoSubstitutionTemplateLiteral(unwrapped);
            const isTernary = ts.isConditionalExpression(unwrapped);
            if (isTernary) ternaryCalls += 1;
            if (name === "translateError") translateErrorCalls += 1;
            if (name === "errorMessage") errorMessageFallbacks += 1;

            const resolved = resolver.resolveValues(arg, sf);
            const strings = collectStrings(resolved, sf, resolver);
            if (strings.length > 0) {
              for (const item of strings) keys.push(item);
            }
            const dynamic =
              !isLiteral &&
              !isTernary &&
              !(
                ts.isBinaryExpression(unwrapped) &&
                (unwrapped.operatorToken.kind ===
                  ts.SyntaxKind.QuestionQuestionToken ||
                  unwrapped.operatorToken.kind ===
                    ts.SyntaxKind.BarBarToken)
              );
            if (dynamic) {
              dynamicKeys.push(arg.getText(sf).replace(/\s+/g, " ").trim());
            }
            if (strings.length === 0 && (isTernary || dynamic)) {
              unresolved.push({
                file: path.relative(SRC_ROOT, file),
                line,
                expr: arg.getText(sf).replace(/\s+/g, " ").trim(),
              });
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return { keys, dynamicKeys, ternaryCalls, translateErrorCalls, errorMessageFallbacks, unresolved };
}

/**
 * Runtime values (API errors, server statuses, already-translated notices) that
 * cannot be enumerated statically. Everything statically resolvable — literal
 * keys, ternary branches, local/imported maps and helper return values — is
 * checked against the dictionary below.
 */
const RUNTIME_DYNAMIC_ALLOWLIST = new Set([
  "drawerError",
  "approvalHistory.error",
  "notice.text",
  "server.status",
  "server.lastError",
  "error",
  "connector.lastError",
  "item.prompt",
  "item.title",
  "step.error",
  "run.error",
  "chat.error",
  "log.status",
  "log.event",
  "log.error",
  "originIssue",
  "routine.lastError",
  "entry.reason",
  "row.role",
  "error.message",
  "errorMessage(error)",
  "caught.message",
  "access",
  "effectLabel(tool.effect)",
  "effectLabel(tool.defaultEffect)",
  "result.server.lastError",
  "result.error",
  "mcpEffectLabel(result.tool.effect)",
  "result.detail",
  "firstError",
  "result.approval.status",
  "fallback",
]);

const result = extractTranslationUsage();

describe("Simplified Chinese i18n coverage", () => {
  it("provides a Chinese dictionary entry for every literal, ternary and resolved dynamic key", () => {
    expect(result.keys.length).toBeGreaterThan(900);
    expect(result.ternaryCalls).toBeGreaterThan(25);
    expect(result.translateErrorCalls).toBeGreaterThan(10);
    expect(result.errorMessageFallbacks).toBeGreaterThan(10);
    expect(result.dynamicKeys.length).toBeGreaterThan(25);
    expect(result.keys).toEqual(
      expect.arrayContaining([
        "Master switch",
        "Needs reauthorization",
        "Webhooks",
        "Feed",
        "Unable to load Thread",
        "Unable to pause the Run",
        "Unable to cancel the Run",
      ]),
    );

    const missing = [...new Set(result.keys)]
      .filter((key) => !(key in zhTranslations))
      .map((key) => JSON.stringify(key));
    expect(
      missing,
      `Missing Simplified Chinese translations:\n${missing.join("\n")}`,
    ).toEqual([]);
  });

  it("allows only known runtime values as unresolved dynamic keys", () => {
    const unexpected = result.unresolved.filter(
      (item) => !RUNTIME_DYNAMIC_ALLOWLIST.has(item.expr),
    );
    expect(
      unexpected,
      `Unresolved dynamic translation keys:\n${unexpected
        .map((item) => `${item.file}:${item.line} :: ${item.expr}`)
        .join("\n")}`,
    ).toEqual([]);
  });

  it("keeps DocumentEditor translation keys canonical English", () => {
    const source = fs.readFileSync(
      path.join(SRC_ROOT, "components/common/document-editor.tsx"),
      "utf8",
    );
    const cjkKeys = [
      ...source.matchAll(
        /\bt\(\s*["'`]([^"'`]*[\u3400-\u9fff][^"'`]*)["'`]/g,
      ),
    ].map((match) => match[1]);
    expect(cjkKeys).toEqual([]);
  });

  it("never stores empty Chinese translation values", () => {
    const empty = Object.entries(zhTranslations)
      .filter(([, value]) => value.trim().length === 0)
      .map(([key]) => key);
    expect(empty).toEqual([]);
  });

  it("keeps Chinese translations aligned with canonical terminology", () => {
    const forbidden = Object.entries(zhTranslations)
      .filter(
        ([key, value]) =>
          /\bPrompt\b/.test(value) ||
          (key !== "create_goal" &&
            /产物库|侧边对话|主对话|构想|追踪中|音频与播客|要求采取部分动作|一律询问|沙盒/.test(
              value,
            )),
      )
      .map(([key]) => key);
    expect(forbidden).toEqual([]);
    expect(zhTranslations["Feed"]).toBe("动态");
    expect(zhTranslations["Ideas"]).toBe("点子");
    expect(zhTranslations["Library"]).toBe("资源库");
    expect(zhTranslations["Main Chat"]).toBe("主聊天");
    expect(zhTranslations["Side Chat"]).toBe("旁聊");
    expect(zhTranslations["Media"]).toBe("影音内容");
    expect(zhTranslations["Podcasts"]).toBe("播客");
    expect(zhTranslations["Relationships"]).toBe("人际关系");
    expect(zhTranslations["Finance"]).toBe("金融");
    expect(zhTranslations["Career"]).toBe("职业");
    expect(zhTranslations["Productivity"]).toBe("效率提升");
    expect(zhTranslations["Tracking"]).toBe("追踪");
    expect(zhTranslations["Ask before some actions"]).toBe("执行某些操作前询问");
    expect(zhTranslations["Always ask"]).toBe("始终询问");
  });
});
