import { globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { RouteConfigEntry } from "@react-router/dev/routes";
import { describe, expect, it } from "vitest";
import { ADMIN_SECTIONS } from "~/admin/adminNav";
import routeConfig from "~/routes";
import { FRONT, NAMED, OTHER, PLACES } from "./page-titles.table";

const APP = resolve(__dirname, "../..");
const read = (file: string) => readFileSync(join(APP, file), "utf8");

/** Routes that draw a page inside the signed-in shell or a portal. */
async function pages(): Promise<string[]> {
  const out = new Set<string>();
  const walk = (entries: RouteConfigEntry[]) => {
    for (const e of entries) {
      if (/(?<!layout)\.tsx$/.test(e.file)) out.add(e.file);
      if (e.children) walk(e.children);
    }
  };
  for (const e of await routeConfig) if (/layout\.tsx$/.test(e.file) && e.children) walk(e.children);
  return [...out].filter((file) => {
    const src = read(file);
    return /export (default|\{ default)/.test(src) && !/default function \w+Redirect|return null;?\s*\}\s*$/.test(src);
  });
}

describe("page titles", () => {
  it("lists every page once", async () => {
    const listed = [PLACES, NAMED, FRONT, OTHER].flatMap((t) => Object.keys(t));
    expect(listed.filter((f, i) => listed.indexOf(f) !== i)).toEqual([]);
    expect((await pages()).filter((f) => !listed.includes(f))).toEqual([]);
  });

  it.each(Object.entries(PLACES))("%s has no visible title", (_, file) => {
    expect(/<PageTitle hidden/.test(read(file)), file).toBe(true);
  });

  it.each(Object.entries(NAMED))("%s shows its name", (_, file) => {
    expect(/<PageTitle(?! hidden)[\s>]|<RecordHeader/.test(read(file)), file).toBe(true);
  });

  it.each(Object.entries(FRONT))("%s opens with a masthead, and nothing else does", (_, file) => {
    expect(read(file), file).toMatch(/<Masthead[\s>]/);
    const files = globSync("**/*.tsx", { cwd: APP }).filter((f) => !f.includes("__tests__") && /<Masthead[\s>]/.test(read(f)));
    expect(files.filter((f) => !Object.values(FRONT).includes(f))).toEqual([]);
  });

  it("gives the applicant form and its reopen page a heading too", () => {
    expect(read("routes/portal.apply.tsx").match(/<PageTitle[\s>]/g)).toHaveLength(2);
    expect(read("components/portal/apply/ReopenApplication.tsx")).toMatch(/<PageTitle>/);
  });

  it("never wraps a hidden title in a header, which would leave an empty row", async () => {
    const files = globSync("**/*.tsx", { cwd: APP }).filter((f) => !f.includes("__tests__"));
    const empty = files.filter((f) => /<header[^>]*>\s*<PageTitle hidden>[^<]*<\/PageTitle>\s*<\/header>/.test(read(f)));
    expect(empty).toEqual([]);
  });

  it("puts pages on the page color, not on a full-height white sheet", () => {
    const files = globSync("**/routes/**/*.tsx", { cwd: APP }).filter((f) => !f.includes("__tests__"));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => /className="[^"]*min-h-dvh[^"]*bg-card|className="[^"]*bg-card[^"]*min-h-dvh/.test(read(f)))).toEqual([]);
    expect(files.filter((f) => /bleedPane: true/.test(read(f))).sort()).toEqual(["members/routes/community.tsx", "routes/home.tsx"]);
  });

  it("names every Admin section only in the trail", () => {
    expect(ADMIN_SECTIONS.length).toBeGreaterThan(5);
    expect(read("admin/adminNav.tsx")).toMatch(/<PageTitle hidden>\{section\.label\}/);
    expect(read("admin/adminNav.tsx")).not.toMatch(/<PageTitle>/);
  });
});
