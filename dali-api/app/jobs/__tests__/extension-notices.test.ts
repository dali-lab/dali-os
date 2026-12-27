import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/extension-notice", () => ({ sendExtensionNoticeIfDue: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { sendExtensionNoticeIfDue } from "~/hiring/lib/extension-notice";
import { runExtensionNotices } from "~/jobs/extension-notices.server";
import { JOBS } from "~/jobs/registry";

const db = prisma as any;
const now = new Date("2026-11-03T12:00:00Z");
const run = () => runExtensionNotices({ now, lastSuccessAt: null, settings: {} });
const sent = (over = {}) => ({ outcome: "sent" as const, attempted: 2, succeeded: 2, failed: 0, alreadySent: 0, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.applicationCycle = {
    findMany: vi.fn().mockResolvedValue([
      { id: "c1", name: "Winter 2027" },
      { id: "c2", name: "Spring 2027" },
    ]),
  };
  vi.mocked(sendExtensionNoticeIfDue).mockResolvedValue(sent());
});

describe("runExtensionNotices", () => {
  it("is registered as a background job", () => {
    expect(JOBS.find((j) => j.name === "extension-notices")?.handler).toBe(runExtensionNotices);
  });

  it("looks only at cycles inside an unsent extension window", async () => {
    await run();

    expect(db.applicationCycle.findMany).toHaveBeenCalledWith({
      where: { extensionNoticeSentAt: null, originalCloseDate: { lt: now }, closeDate: { gt: now } },
      select: { id: true, name: true },
    });
  });

  it("sends for each due cycle and counts the notices queued", async () => {
    vi.mocked(sendExtensionNoticeIfDue).mockResolvedValueOnce(sent({ succeeded: 3 }));

    expect(await run()).toEqual({ items: 5, failed: 0, errors: [] });
    expect(vi.mocked(sendExtensionNoticeIfDue).mock.calls.map((c) => c[0])).toEqual(["c1", "c2"]);
  });

  it("records a cycle that throws as a failure and keeps going", async () => {
    vi.mocked(sendExtensionNoticeIfDue).mockRejectedValueOnce(new Error("db down"));

    const res = await run();

    expect(res).toMatchObject({ items: 2, failed: 1 });
    expect(res.errors?.[0]).toContain("db down");
  });

  it("records recipients that could not be queued as a failure", async () => {
    vi.mocked(sendExtensionNoticeIfDue).mockResolvedValueOnce(sent({ succeeded: 1, failed: 1 }));

    expect(await run()).toMatchObject({ items: 3, failed: 1 });
  });

  it("notes cycles with no email template set", async () => {
    vi.mocked(sendExtensionNoticeIfDue).mockResolvedValueOnce({ outcome: "preflight_skipped", missing: "template" });

    expect(await run()).toMatchObject({ items: 2, note: "No extension notice email set for Winter 2027" });
  });

  it("throws when the applications Gmail account is not connected", async () => {
    vi.mocked(sendExtensionNoticeIfDue).mockResolvedValue({ outcome: "preflight_skipped", missing: "gmail" });

    await expect(run()).rejects.toThrow(/Gmail/);
  });

  it("does nothing when no cycle is due", async () => {
    db.applicationCycle.findMany.mockResolvedValue([]);

    expect(await run()).toEqual({ items: 0, failed: 0, errors: [] });
    expect(sendExtensionNoticeIfDue).not.toHaveBeenCalled();
  });
});
