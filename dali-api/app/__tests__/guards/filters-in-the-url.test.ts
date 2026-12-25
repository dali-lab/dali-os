import { describe, expect, it } from "vitest";
import { appSourceFiles, readAppFile } from "./lib/source";

const GUIDE = "A filtered list keeps its search and filters in the URL. Use useSearchParamState or useSearchParamChoice.";

/** Lists that aren't a page of their own, and why. */
const OWN_STATE: Record<string, string> = {
};

const STATE = /const \[(\w+), \w+\] = useState\b/g;

/** The state names a file hands to a filter: `value: x` or `value={x}`, `values: x`, and `useColumnFilters` without `inUrl`. */
export function filtersKeptInState(source: string): string[] {
  const held = [...source.matchAll(STATE)].map((m) => m[1]!);
  const bars = [...source.matchAll(/<(?:FilterBar|ColumnFilters)\b[\s\S]*?\n\s*\/>/g)].map((m) => m[0]).join("\n");
  const defined = [...source.matchAll(/\b(?:choiceFilter|listFilter)\(\{[\s\S]*?\}\)/g)].map((m) => m[0]).join("\n");
  const names = held.filter((name) => new RegExp(`\\bvalues?: (?:\\[?\\.{0,3})?${name}\\b`).test(`${bars}\n${defined}`));
  const local = [...source.matchAll(/useColumnFilters\(([^;]*)\);/g)].filter((m) => !m[1]!.includes("inUrl")).map(() => "useColumnFilters");
  return [...names, ...local];
}

describe("filters", () => {
  const files = appSourceFiles().filter((f) => /<(FilterBar|ColumnFilters)\b/.test(readAppFile(f)));
  const offenders = files.filter((f) => filtersKeptInState(readAppFile(f)).length > 0);

  it("live in the URL, so they survive a reload and the back button", () => {
    expect(offenders.filter((f) => !OWN_STATE[f]), GUIDE).toEqual([]);
  });

  it("list no exception that is no longer one", () => {
    expect(Object.keys(OWN_STATE).filter((f) => !offenders.includes(f))).toEqual([]);
  });

  it("are caught when a page holds them in state", () => {
    const page = 'const [query, setQuery] = useState("");\n<FilterBar\n  search={{ value: query, onChange: setQuery }}\n/>';
    expect(filtersKeptInState(page)).toEqual(["query"]);
    const apart = 'const [kind, setKind] = useState("");\nconst filters = [\n  choiceFilter({ key: "kind", label: "Kind", value: kind, options, onChange: setKind }),\n];';
    expect(filtersKeptInState(apart)).toEqual(["kind"]);
    expect(filtersKeptInState(apart.replace('useState("")', 'useSearchParamState("kind")'))).toEqual([]);
  });
});
