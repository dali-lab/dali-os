import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { API_ROOT } from "./source";

/** Every relation field in `prisma/schema.prisma` whose type is the `User` model, on any model. */
export function userRelationFields(schema = readFileSync(join(API_ROOT, "prisma/schema.prisma"), "utf8")): Set<string> {
  const fields = new Set<string>();
  let inModel = false;
  for (const raw of schema.split("\n")) {
    const line = raw.trim();
    if (/^model\s+\w+\s*\{/.test(line)) inModel = true;
    else if (line === "}") inModel = false;
    else if (inModel) {
      const field = /^(\w+)\s+User(\?|\[\])?(\s|$)/.exec(line);
      if (field) fields.add(field[1]);
    }
  }
  return fields;
}

function propertyName(node: ts.ObjectLiteralElementLike): string | null {
  if (!ts.isPropertyAssignment(node)) return null;
  return ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : null;
}

function hasProperty(object: ts.ObjectLiteralExpression, name: string): boolean {
  return object.properties.some(
    (p) => propertyName(p) === name || (ts.isShorthandPropertyAssignment(p) && p.name.text === name),
  );
}

function insideCount(node: ts.Node): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isPropertyAssignment(parent) && propertyName(parent) === "_count") return true;
  }
  return false;
}

export type WholeUserRow = { relation: string; line: number };

/**
 * Places where a Prisma query loads a whole `User` row through a relation: `user: true`, or
 * `user: { include: … }` with no `select`. Counting relations under `_count` is not a row load.
 */
export function wholeUserRows(sf: ts.SourceFile, relations: Set<string>): WholeUserRow[] {
  const found: WholeUserRow[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node)) {
      const name = propertyName(node);
      if (name && relations.has(name)) {
        const value = node.initializer;
        const whole =
          value.kind === ts.SyntaxKind.TrueKeyword ||
          (ts.isObjectLiteralExpression(value) && hasProperty(value, "include") && !hasProperty(value, "select"));
        if (whole && !insideCount(node)) {
          found.push({ relation: name, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}
