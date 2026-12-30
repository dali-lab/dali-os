import { describe, expect, it } from "vitest";
import ts from "typescript";
import { appSourceFiles, readAppFile } from "./lib/source";

const GUIDE = "A list of people to pick from shows each one's photo. Build the options with `personOption` from components/ui/PersonPicker.";

const NAMES_A_PERSON = /\b(memberName|memberLabel|fullName|personName|candidateName|interviewerName|piName|mentorName|ownerName|firstName)\b/;
const PEOPLE =
  /^(\w*(people|person|persons|members?|mentors?|mentees?|staff|owners?|users?|interviewers?|reviewers?|instructors?|holders?|contacts?|roster|attendees?|alumni|assignees?|approvers?|authors?|submitters?))$/i;

/** People lists that stay as words, and why. */
const WORDS_ONLY: Record<string, string> = {
  "projects/progress/board/model.ts: name": "Columns of a board grouped by owner, not a picker",
};

const nameOf = (p: ts.ObjectLiteralElementLike) =>
  (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) ? p.name.getText() : "";

function mappedList(node: ts.ObjectLiteralExpression): string {
  let n: ts.Node = node.parent;
  while (ts.isParenthesizedExpression(n)) n = n.parent;
  if (!ts.isArrowFunction(n) || !ts.isCallExpression(n.parent)) return "";
  let from: ts.Expression = n.parent.expression;
  while (ts.isPropertyAccessExpression(from) || ts.isCallExpression(from)) {
    if (ts.isCallExpression(from)) {
      from = from.expression;
      continue;
    }
    if (!["map", "filter", "sort", "slice", "flatMap"].includes(from.name.text)) return from.name.text;
    from = from.expression;
  }
  return from.getText();
}

/** The labels of options in this source that name a person without a picture. */
export function peopleWithoutPhotos(source: string): string[] {
  const file = ts.createSourceFile("f.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isObjectLiteralExpression(n) && !n.properties.some(ts.isSpreadAssignment)) {
      const names = n.properties.map(nameOf);
      if (names.includes("value") && names.includes("label") && !names.includes("icon")) {
        const label = n.properties[names.indexOf("label")]!;
        const text = ts.isPropertyAssignment(label) ? label.initializer.getText() : label.getText();
        if (NAMES_A_PERSON.test(text) || (PEOPLE.test(mappedList(n)) && !ts.isStringLiteral((label as ts.PropertyAssignment).initializer ?? label))) found.push(text);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return found;
}

describe("lists of people to pick from", () => {
  const offenders = appSourceFiles().flatMap((f) => peopleWithoutPhotos(readAppFile(f)).map((label) => `${f}: ${label}`));

  it("show a photo or initials beside every name", () => {
    expect(offenders.filter((o) => !WORDS_ONLY[o]), GUIDE).toEqual([]);
  });

  it("list no exception that is no longer one", () => {
    expect(Object.keys(WORDS_ONLY).filter((o) => !offenders.includes(o))).toEqual([]);
  });

  it("are caught when a name stands alone", () => {
    expect(peopleWithoutPhotos("pool.map((m) => ({ value: m.id, label: memberName(m) }))")).toEqual(["memberName(m)"]);
    expect(peopleWithoutPhotos("data.members.filter(ok).map((m) => ({ value: m.id, label: m.name }))")).toEqual(["m.name"]);
    expect(peopleWithoutPhotos('const o = [{ value: card.piUserId, label: card.piName ?? "Former" }];')).toEqual(['card.piName ?? "Former"']);
    expect(peopleWithoutPhotos("members.map((m) => ({ value: m.id, label: m.name, icon: a }))")).toEqual([]);
    expect(peopleWithoutPhotos("members.map((m) => ({ ...personOption(m), label: m.name }))")).toEqual([]);
    expect(peopleWithoutPhotos("groups.map((g) => ({ value: g.id, label: g.name }))")).toEqual([]);
  });
});
