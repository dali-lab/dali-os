import { describe, expect, it } from "vitest";
import { appElements, sample, type El } from "./lib/elements";
import { readAppFile } from "./lib/source";
import leftovers from "./look-rules.baseline.json";
import { OWN_LOOK, RULES, type Rule } from "./look-rules.table";

const GUIDE = "See STYLE_GUIDE.md. The baseline only shrinks: don't add to them.";
const RULE_LIST = Object.entries(RULES) as [string, Rule][];
const FILES = [...appElements()].filter(([f]) => !OWN_LOOK.test(f)).map(([file, els]) => ({ file, els, source: readAppFile(file) }));
const BASELINE: Record<string, Record<string, number>> = leftovers;

const excused = (rule: Rule, file: string) => Object.keys(rule.except ?? {}).find((e) => (e.endsWith("/") ? file.startsWith(e) : file === e));
const lineOf = (hit: El | number) => (typeof hit === "number" ? hit : hit.line);
const caught = (rule: Rule, given: string | [string, string]) => {
  const [file, source] = typeof given === "string" ? ["sample.tsx", given] : given;
  return rule.find(sample(source, file), source, file).length;
};

describe.each(RULE_LIST)("%s", (name, rule) => {
  it("is caught in each way it can be written, and nothing else is", () => {
    expect(rule.breaks.filter((s) => caught(rule, s) === 0), "Not caught").toEqual([]);
    expect(rule.allows.filter((s) => caught(rule, s) > 0), "Caught by mistake").toEqual([]);
  });

  it("is in no file but the listed ones", () => {
    const found: Record<string, number[]> = {};
    const used = new Set<string>();
    for (const { file, els, source } of FILES) {
      const hits = rule.find(els, source, file);
      if (hits.length === 0) continue;
      const reason = excused(rule, file);
      if (reason) used.add(reason);
      else found[file] = hits.map(lineOf);
    }
    const allowed = BASELINE[name] ?? {};
    const added = Object.entries(found).filter(([f, lines]) => lines.length > (allowed[f] ?? 0)).map(([f, lines]) => `app/${f}:${lines.join(",")}`);
    expect(added, `Use ${rule.use} ${GUIDE}`).toEqual([]);
    const stale = Object.entries(allowed).filter(([f, n]) => n > (found[f]?.length ?? 0)).map(([f, n]) => `${f}: listed ${n}, now ${found[f]?.length ?? 0}`);
    expect(stale, "Fixed. Lower or remove these in the look-rules.baseline.json.").toEqual([]);
    expect(Object.keys(rule.except ?? {}).filter((e) => !used.has(e)), "No longer needs an exception. Remove it from look-rules.table.ts.").toEqual([]);
  });
});

describe("the baseline", () => {
  it("names only rules that exist", () => {
    expect(Object.keys(BASELINE).filter((r) => !(r in RULES))).toEqual([]);
  });
});
