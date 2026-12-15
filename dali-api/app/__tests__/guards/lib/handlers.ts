import ts from "typescript";
import { parseAppFile, resolveAppImport } from "./source";

export type Reach = {
  /** Names of functions the handler calls or passes along, through local helpers and followed imports, in source order. */
  calls: Set<string>;
  /** Property names read or destructured, e.g. `roles.isAdmin`. */
  props: Set<string>;
  /** Calls and property reads together, in the order the handler reaches them. */
  sequence: Set<string>;
  /** `request.headers.get("x-…")` style string arguments, for shared-secret checks. */
  headers: Set<string>;
  /** App modules the handler takes a value from. Empty for a handler that only redirects or returns a constant. */
  modules: Set<string>;
};

export type ReachRules = {
  /** Helpers the caller already understands. They are recorded but never opened. */
  isPrimitive: (name: string) => boolean;
  /** True when a helper's own reach shows it resolves the caller's identity itself. */
  authenticates: (reach: Reach) => boolean;
};

type ImportRef = { from: string; name: string };
type ExportRef = { kind: "local"; name: string } | { kind: "reexport"; from: string; name: string };

type ModuleInfo = {
  path: string;
  locals: Map<string, ts.Node>;
  imports: Map<string, ImportRef>;
  exports: Map<string, ExportRef>;
  starExports: string[];
};

const MAX_IMPORT_DEPTH = 4;

/** Imported helpers with these name shapes are opened to see which known helpers they call. */
const GUARD_LIKE = /^(require|guard|gate|assert|authenticate|authorize)[A-Z]|(Action|Loader)$/;

/** Identifiers that carry the incoming request into a helper. */
const REQUEST_NAMES = new Set(["request", "req", "args"]);

function passesRequest(call: ts.CallExpression): boolean {
  const mentions = (node: ts.Node): boolean =>
    (ts.isIdentifier(node) && REQUEST_NAMES.has(node.text)) || (ts.forEachChild(node, mentions) ?? false);
  return call.arguments.some(mentions);
}

const modules = new Map<string, ModuleInfo>();

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((m) => m.kind === kind) ?? false);
}

function dynamicImportSpecifier(node: ts.Expression | undefined): string | null {
  let expr = node;
  while (expr && (ts.isAwaitExpression(expr) || ts.isParenthesizedExpression(expr))) expr = expr.expression;
  if (
    expr &&
    ts.isCallExpression(expr) &&
    expr.expression.kind === ts.SyntaxKind.ImportKeyword &&
    expr.arguments.length === 1 &&
    ts.isStringLiteralLike(expr.arguments[0])
  ) {
    return expr.arguments[0].text;
  }
  return null;
}

function moduleInfo(path: string): ModuleInfo {
  const cached = modules.get(path);
  if (cached) return cached;
  const sf = parseAppFile(path);
  const info: ModuleInfo = { path, locals: new Map(), imports: new Map(), exports: new Map(), starExports: [] };
  modules.set(path, info);

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const clause = stmt.importClause;
      if (!clause || clause.isTypeOnly) continue;
      const from = resolveAppImport(path, stmt.moduleSpecifier.text);
      if (!from) continue;
      if (clause.name) info.imports.set(clause.name.text, { from, name: "default" });
      if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const el of clause.namedBindings.elements) {
          if (!el.isTypeOnly) info.imports.set(el.name.text, { from, name: (el.propertyName ?? el.name).text });
        }
      }
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      info.locals.set(stmt.name.text, stmt);
      if (hasModifier(stmt, ts.SyntaxKind.ExportKeyword)) {
        info.exports.set(stmt.name.text, { kind: "local", name: stmt.name.text });
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
        info.locals.set(decl.name.text, decl.initializer);
        if (hasModifier(stmt, ts.SyntaxKind.ExportKeyword)) {
          info.exports.set(decl.name.text, { kind: "local", name: decl.name.text });
        }
      }
    } else if (ts.isExportDeclaration(stmt)) {
      const from =
        stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)
          ? resolveAppImport(path, stmt.moduleSpecifier.text)
          : null;
      if (!stmt.exportClause) {
        if (from) info.starExports.push(from);
      } else if (ts.isNamedExports(stmt.exportClause) && !stmt.isTypeOnly) {
        for (const el of stmt.exportClause.elements) {
          const source = (el.propertyName ?? el.name).text;
          if (stmt.moduleSpecifier) {
            if (from) info.exports.set(el.name.text, { kind: "reexport", from, name: source });
          } else {
            info.exports.set(el.name.text, { kind: "local", name: source });
          }
        }
      }
    }
  }

  const findDynamicImports = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
      const specifier = dynamicImportSpecifier(node.initializer);
      const from = specifier ? resolveAppImport(path, specifier) : null;
      if (from) {
        for (const el of node.name.elements) {
          if (!ts.isIdentifier(el.name) || info.imports.has(el.name.text)) continue;
          const source = el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName.text : el.name.text;
          info.imports.set(el.name.text, { from, name: source });
        }
      }
    }
    ts.forEachChild(node, findDynamicImports);
  };
  findDynamicImports(sf);
  return info;
}

type Resolved = { mod: ModuleInfo; name: string; node: ts.Node };

function resolveExport(path: string, name: string, hops = 0): Resolved | null {
  if (hops > 6) return null;
  const mod = moduleInfo(path);
  const ref = mod.exports.get(name);
  if (ref?.kind === "reexport") return resolveExport(ref.from, ref.name, hops + 1);
  if (ref?.kind === "local") {
    const node = mod.locals.get(ref.name);
    if (node) return { mod, name: ref.name, node };
    const imported = mod.imports.get(ref.name);
    return imported ? resolveExport(imported.from, imported.name, hops + 1) : null;
  }
  for (const star of mod.starExports) {
    const found = resolveExport(star, name, hops + 1);
    if (found) return found;
  }
  return null;
}

/** True when a handler hands its whole job to something else: an alias, a factory call, or a one-statement body. */
function delegatesWholesale(node: ts.Node): boolean {
  if (ts.isIdentifier(node) || ts.isCallExpression(node)) return true;
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)) {
    if (!node.body) return false;
    if (!ts.isBlock(node.body)) return true;
    return node.body.statements.length === 1 && ts.isReturnStatement(node.body.statements[0]);
  }
  return false;
}

/** False for identifiers that only name a property, parameter or declaration. */
function isReference(id: ts.Identifier): boolean {
  const parent = id.parent;
  if (
    (ts.isPropertyAssignment(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isVariableDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isJsxAttribute(parent)) &&
    parent.name === id
  ) {
    return false;
  }
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return false;
  if (ts.isBindingElement(parent)) return parent.initializer === id;
  return true;
}

function emptyReach(): Reach {
  return { calls: new Set(), props: new Set(), sequence: new Set(), headers: new Set(), modules: new Set() };
}

function merge(into: Reach, from: Reach) {
  for (const key of ["calls", "props", "sequence", "headers", "modules"] as const) for (const v of from[key]) into[key].add(v);
}

const memo = new Map<string, Reach | "pending">();

function reachOfSymbol(
  mod: ModuleInfo,
  name: string,
  node: ts.Node,
  depth: number,
  followAll: boolean,
  rules: ReachRules,
): Reach {
  const key = `${mod.path}#${name}#${depth >= MAX_IMPORT_DEPTH ? "leaf" : "open"}#${followAll}`;
  const cached = memo.get(key);
  if (cached === "pending") return emptyReach();
  if (cached) return cached;
  memo.set(key, "pending");
  const reach = emptyReach();

  const visit = (current: ts.Node) => {
    if (ts.isTypeNode(current)) return;
    if (ts.isPropertyAccessExpression(current)) {
      visit(current.expression);
      reach.props.add(current.name.text);
      reach.sequence.add(current.name.text);
      if (ts.isCallExpression(current.parent) && current.parent.expression === current) {
        reach.calls.add(current.name.text);
      }
      return;
    }
    if (ts.isBindingElement(current)) {
      const source = current.propertyName ?? current.name;
      if (ts.isIdentifier(source)) {
        reach.props.add(source.text);
        reach.sequence.add(source.text);
      }
    }
    if (ts.isStringLiteralLike(current) && /^(x-|authorization$)/i.test(current.text)) {
      reach.headers.add(current.text.toLowerCase());
    }
    if (ts.isIdentifier(current)) {
      if (!isReference(current)) return;
      const id = current.text;
      const local = mod.locals.get(id);
      const imported = mod.imports.get(id);
      const isCallee = ts.isCallExpression(current.parent) && current.parent.expression === current;
      if (isCallee || imported) {
        reach.calls.add(id);
        reach.sequence.add(id);
      }
      if (imported) reach.modules.add(imported.from);
      if (id === "process") reach.modules.add("process");
      if (rules.isPrimitive(id)) return;
      if (local && local !== node) {
        merge(reach, reachOfSymbol(mod, id, local, depth, false, rules));
      } else if (imported && depth < MAX_IMPORT_DEPTH) {
        const named = followAll || GUARD_LIKE.test(id);
        const handedRequest = isCallee && passesRequest(current.parent as ts.CallExpression);
        if (!named && !handedRequest) return;
        const target = resolveExport(imported.from, imported.name);
        if (!target) return;
        const inner = reachOfSymbol(
          target.mod,
          target.name,
          target.node,
          depth + 1,
          delegatesWholesale(target.node) && followAll,
          rules,
        );
        if (named || rules.authenticates(inner)) merge(reach, inner);
      }
      return;
    }
    ts.forEachChild(current, visit);
  };
  visit(node);

  memo.set(key, reach);
  return reach;
}

export type HandlerKind = "loader" | "action";

/**
 * What a route module's `loader` or `action` reaches. Null when the module has no such export.
 *
 * Local helpers are always opened. An imported helper is opened when its name reads as a guard
 * (`requireX`, `guardX`, `gateX`, `xAction`), when the handler is only an alias for it, or when it
 * is handed the request and turns out to resolve the caller's identity itself.
 */
export function handlerReach(routeFile: string, kind: HandlerKind, rules: ReachRules): Reach | null {
  const target = resolveExport(routeFile, kind);
  if (!target) return null;
  return reachOfSymbol(target.mod, target.name, target.node, 0, delegatesWholesale(target.node), rules);
}
