import { describe, expect, it } from "vitest";
import ts from "typescript";
import { appSourceFiles, readAppFile } from "./lib/source";

const GUIDE = "A filter that lists kinds, types, spaces or drives shows each one's icon. Give the options `icon`, or the column `optionIcon`.";

const PICTURED = new Set(["Type", "Kind", "Space", "Drive"]);

/** Filters whose choices are only words everywhere in the app, and why. */
const WORDS_ONLY: Record<string, string> = {
  "education/components/OfferingsBrowser.tsx: Type": "Miniseries, workshop and fellowship have no icon anywhere",
  "partners/routes/core.partners.directory.tsx: Type": "Organization types have no icon anywhere",
};

function prop(node: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const p of node.properties) {
    if (ts.isPropertyAssignment(p) && p.name.getText() === name) return p.initializer;
    if (ts.isShorthandPropertyAssignment(p) && p.name.text === name) return p.name;
  }
  return undefined;
}

/** The labels of filters in this source whose options are words alone. */
export function filtersWithoutIcons(source: string): string[] {
  const file = ts.createSourceFile("f.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declared = new Map<string, ts.Expression>();
  const collect = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && n.initializer) declared.set(n.name.getText(), n.initializer);
    ts.forEachChild(n, collect);
  };
  collect(file);

  const pictured = (options: ts.Expression): boolean => {
    const value = ts.isIdentifier(options) ? declared.get(options.text) : options;
    if (!value) return false;
    if (ts.isArrayLiteralExpression(value)) return value.elements.every((e) => /\bicon\b/.test(e.getText()));
    return /\bicon\b/.test(value.getText());
  };

  const found: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isObjectLiteralExpression(n)) {
      const label = prop(n, "label");
      if (label && ts.isStringLiteral(label) && PICTURED.has(label.text)) {
        const call = ts.isCallExpression(n.parent) && /^(choiceFilter|listFilter)$/.test(n.parent.expression.getText());
        const column = ts.isArrayLiteralExpression(n.parent) && !!prop(n, "key") && !!prop(n, "icon") && !prop(n, "onSelect") && !prop(n, "renderPicker");
        const options = prop(n, "options");
        if (call ? !options || !pictured(options) : column && !prop(n, "optionIcon")) found.push(label.text);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}

describe("filters that list kinds, types, spaces or drives", () => {
  const offenders = appSourceFiles()
    .filter((f) => /\b(choiceFilter|listFilter|ColumnFilters)\b/.test(readAppFile(f)))
    .flatMap((f) => filtersWithoutIcons(readAppFile(f)).map((label) => `${f}: ${label}`));

  it("show an icon beside every choice", () => {
    expect(offenders.filter((o) => !WORDS_ONLY[o]), GUIDE).toEqual([]);
  });

  it("list no exception that is no longer one", () => {
    expect(Object.keys(WORDS_ONLY).filter((o) => !offenders.includes(o))).toEqual([]);
  });

  it("are caught when some or all choices are words alone", () => {
    const filter = (options: string) => `const OPTIONS = [{ value: "a", label: "A" }];\nchoiceFilter({ key: "space", label: "Space", options: ${options} });`;
    expect(filtersWithoutIcons(filter("OPTIONS"))).toEqual(["Space"]);
    expect(filtersWithoutIcons(filter('[{ value: "a", label: "A", icon: x }, { value: "b", label: "B" }]'))).toEqual(["Space"]);
    expect(filtersWithoutIcons(filter('[{ value: "a", label: "A", icon: x }]'))).toEqual([]);
    expect(filtersWithoutIcons(filter("rows.map((r) => ({ ...r, icon: r.icon }))"))).toEqual([]);
    expect(filtersWithoutIcons('const C = [{ key: "kind", label: "Kind", icon: Shapes }];')).toEqual(["Kind"]);
    expect(filtersWithoutIcons('const C = [{ key: "kind", label: "Kind", icon: Shapes, optionIcon: f }];')).toEqual([]);
  });
});
