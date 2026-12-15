import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ findUnique: vi.fn(), updateMany: vi.fn() }));
vi.mock("~/lib/db.server", () => ({ prisma: { scheduledJob: { findUnique: h.findUnique, updateMany: h.updateMany } } }));

import { readRecentFailures, writeRecentFailures } from "../job-failure-memory.server";

const NOW = new Date("2026-12-14T00:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000).toISOString();

beforeEach(() => vi.resetAllMocks());

describe("readRecentFailures", () => {
  it("keeps entries inside the window and drops older or malformed ones", async () => {
    h.findUnique.mockResolvedValue({ state: { failed: { a: daysAgo(1), b: daysAgo(5), c: 42 } } });
    expect(await readRecentFailures("job", NOW, 3)).toEqual({ a: daysAgo(1) });
    expect(h.findUnique).toHaveBeenCalledWith({ where: { name: "job" }, select: { state: true } });
  });

  it.each([null, { state: null }, { state: {} }, { state: { failed: "x" } }])("reads %j as no failures", async (row) => {
    h.findUnique.mockResolvedValue(row);
    expect(await readRecentFailures("job", NOW, 3)).toEqual({});
  });
});

describe("writeRecentFailures", () => {
  it("keeps the newest entries up to the cap", async () => {
    await writeRecentFailures("job", { old: daysAgo(3), mid: daysAgo(2), new: daysAgo(1) }, 2);
    expect(h.updateMany).toHaveBeenCalledWith({
      where: { name: "job" },
      data: { state: { failed: { new: daysAgo(1), mid: daysAgo(2) } } },
    });
  });
});
