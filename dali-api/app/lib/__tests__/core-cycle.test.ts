import { describe, it, expect, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));

import { cycleSortKeyRange } from "~/lib/core-cycle.server";

describe("cycleSortKeyRange", () => {
  it.each([
    ["26S", 262],
    ["26X", 263],
    ["26F", 264],
    ["27W", 271],
  ])("%s covers 26S through the 27S handoff", (_code, sortKey) => {
    expect(cycleSortKeyRange(sortKey)).toEqual({ gte: 262, lt: 273 });
  });

  it("starts the next cohort's cycle at its own Spring", () => {
    expect(cycleSortKeyRange(272)).toEqual({ gte: 272, lt: 283 });
  });
});
