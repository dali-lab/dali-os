import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { reviewHref, reviewPriorHref } from "~/hiring/lib/review-href";

it("names the domain when there is one", () => {
  expect(reviewHref("a1", "d1")).toBe("/hiring/reviewer/application/a1?domain=d1");
  expect(reviewHref("a1")).toBe("/hiring/reviewer/application/a1");
  expect(reviewPriorHref("a1", "p1", "d1")).toBe("/hiring/reviewer/application/a1/prior/p1?domain=d1");
});

it("is the only place a review link is built", () => {
  const root = join(process.cwd(), "app");
  const builders = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/__tests__|^generated/.test(f))
    .filter((f) => readFileSync(join(root, f), "utf8").includes("/hiring/reviewer/application/${"));
  expect(builders).toEqual([join("hiring", "lib", "review-href.ts")]);
});
