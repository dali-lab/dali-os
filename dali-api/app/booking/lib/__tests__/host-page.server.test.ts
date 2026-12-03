import { beforeEach, describe, expect, it, vi } from "vitest";

const p = vi.hoisted(() => ({
  user: { findUniqueOrThrow: vi.fn() },
  userCalendarLink: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: p, Prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/booking/lib/route-helpers.server", () => ({ bookingFlagOn: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));
vi.mock("~/booking/lib/slots.server", () => ({
  calendarCoverage: vi.fn(async () => ({ connected: true, syncError: false })),
  loadHostTimezone: vi.fn(async () => "America/New_York"),
  loadWorkingHours: vi.fn(async () => [
    { dayOfWeek: 1, enabled: true, startMinute: 540, endMinute: 1020 },
    { dayOfWeek: 2, enabled: false, startMinute: 540, endMinute: 1020 },
    { dayOfWeek: 3, enabled: true, startMinute: 600, endMinute: 600 },
  ]),
  loadHostBusy: vi.fn(async () => [
    { start: new Date("2026-12-08T19:00:00Z"), end: new Date("2026-12-08T20:00:00Z") },
  ]),
}));

import { loadHostBusy } from "~/booking/lib/slots.server";
import { loadEditorContext } from "~/booking/lib/host-page.server";

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-01T15:00:00Z") });
  p.user.findUniqueOrThrow.mockResolvedValue({ id: "u1", handle: "ada", firstName: "Ada", lastName: "Lovelace", photoUrl: null });
  p.userCalendarLink.findMany.mockResolvedValue([]);
});

describe("loadEditorContext", () => {
  it("loads the signed-in host's busy times for next week, Sunday to Sunday in their zone", async () => {
    const ctx = await loadEditorContext("u1");
    expect(loadHostBusy).toHaveBeenCalledWith(
      "u1",
      new Date("2026-12-06T05:00:00.000Z"),
      new Date("2026-12-13T05:00:00.000Z"),
    );
    expect(ctx.busyWeek).toEqual({
      startIso: "2026-12-06T00:00:00.000Z",
      busy: [{ start: "2026-12-08T19:00:00.000Z", end: "2026-12-08T20:00:00.000Z" }],
    });
  });

  it("offers only the enabled, non-empty working hours to copy into custom hours", async () => {
    const ctx = await loadEditorContext("u1");
    expect(ctx.workingWindows).toEqual([{ dayOfWeek: 1, startMinute: 540, endMinute: 1020 }]);
  });
});
