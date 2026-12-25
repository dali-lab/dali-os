import { globSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { quoted } from "~/lib/confirm-copy";

const APP = resolve(process.cwd(), "app");
const SOURCES = globSync("**/*.{ts,tsx}", { cwd: APP })
  .filter((f) => !/__tests__|\.test\.|^mcp\/|^generated\//.test(f))
  .map((file) => ({ file, source: readFileSync(resolve(APP, file), "utf8") }));

const PHRASES = [
  /^Cancel /,
  / anyway$/,
  /^(Mark|Make|Turn|Stop|Sign|Log|Run|Move) /,
  /^(Start over|End now|Level up|Close out|Approve all|Retry all)$/,
  /^Accept and /,
  /^Create \+ invite$/,
  /^(Enable for everyone|Force ready|Let them rebook|Unmark ready|Open domain|File future meetings here)$/,
  /^(Add link|Use a Drive deck|Use this form|Add Core title|Add slides|Set batch)$/,
];
const allowed = (label: string) => /^[A-Z][a-z]+(-[a-z]+)?$/.test(label) || PHRASES.some((p) => p.test(label));

const labels = () =>
  SOURCES.flatMap(({ file, source }) =>
    [...source.matchAll(/confirmLabel:([^\n]*)/g)].flatMap(([, rest]) => {
      const value = rest.split(/,\s*(?:tone|cancelLabel|description|validate)\b/)[0];
      return [...value.matchAll(/["']([A-Z][^"']*)["']/g)].map(([, label]) => ({ file, label }));
    }),
  );

describe("confirm dialogs", () => {
  it("have a button that is the verb alone, since the title names the thing", () => {
    expect(labels().length).toBeGreaterThan(150);
    expect(labels().filter(({ label }) => !allowed(label))).toEqual([]);
  });

  it("put a typed title in curly quotes", () => {
    const straight = SOURCES.filter(({ source }) => /(?:Delete|Remove|Archive|Discard|Withdraw|Cancel|Move) "\$\{[^}]*\}"[^`]*\?`/.test(source));
    expect(straight.map((s) => s.file)).toEqual([]);
  });
});

describe("quoted", () => {
  it("quotes a title, and says what an untitled thing is", () => {
    expect(quoted("  Budget ", "this page")).toBe("“Budget”");
    expect(quoted("  ", "this page")).toBe("this page");
    expect(quoted(null, "this page")).toBe("this page");
  });
});
