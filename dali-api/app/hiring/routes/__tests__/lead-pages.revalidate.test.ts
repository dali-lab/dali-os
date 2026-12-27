import { describe, it, expect, vi } from "vitest";
import type { ShouldRevalidateFunctionArgs } from "react-router";

vi.mock("~/lib/db.server");

import { shouldRevalidate as domainLead } from "~/hiring/routes/domain-lead";
import { shouldRevalidate as reviewerPage } from "~/hiring/routes/reviewer.application.$id";
import { shouldRevalidate as leadCycle } from "~/hiring/routes/lead.cycle.$id";

const args = (current: string, next: string, formMethod?: string) =>
  ({
    currentUrl: new URL(`https://dali.test/p${current}`),
    nextUrl: new URL(`https://dali.test/p${next}`),
    formMethod,
    defaultShouldRevalidate: true,
  }) as ShouldRevalidateFunctionArgs;

describe("domain lead shouldRevalidate", () => {
  it("skips client-only params", () => {
    expect(domainLead(args("", "?domain=d1"))).toBe(false);
    expect(domainLead(args("?domain=d1", "?domain=d1&q=ada&sort=name&dir=desc&app_filter=finalize"))).toBe(false);
  });
  it("revalidates when ?cycle= changes", () => {
    expect(domainLead(args("", "?cycle=c1"))).toBe(true);
    expect(domainLead(args("?cycle=c1&domain=d1", "?cycle=c2&domain=d1"))).toBe(true);
  });
  it("revalidates after a mutation", () => {
    expect(domainLead(args("?domain=d1", "?domain=d2", "POST"))).toBe(true);
  });
});

describe("cycle page shouldRevalidate", () => {
  it("refetches when the phase changes, so its progress marks are current", () => {
    expect(leadCycle(args("?tab=setup", "?tab=review"))).toBe(true);
  });
  it("doesn't refetch the cycle for a filter", () => {
    expect(leadCycle(args("?tab=review", "?tab=review&q=ada"))).toBe(false);
  });
  it("refetches after a save, and on a plain reload", () => {
    expect(leadCycle(args("?tab=setup", "?tab=setup&notice=term-dates-saved", "POST"))).toBe(true);
    expect(leadCycle(args("?tab=setup", "?tab=setup"))).toBe(true);
  });
});

describe("reviewer page shouldRevalidate", () => {
  it("doesn't refetch the application to switch between answers and the review", () => {
    expect(reviewerPage(args("", "?view=review"))).toBe(false);
    expect(reviewerPage(args("?domain=a", "?domain=b"))).toBe(true);
  });
  it("refetches after a save", () => {
    expect(reviewerPage(args("?view=review", "?view=review", "POST"))).toBe(true);
  });
});
