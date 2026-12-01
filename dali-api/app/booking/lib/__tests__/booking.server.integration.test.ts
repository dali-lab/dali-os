import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/booking/lib/booking-email.server", () => ({
  sendGuestEmail: vi.fn(),
  sendBookingCode: vi.fn(),
  notifyHost: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { zonedWallTimeUtc } from "~/lib/timezone";
import { holdSlot } from "~/booking/lib/booking.server";
import { OWNER_SELECT, createLink, type LinkWithOwner } from "~/booking/lib/links.server";
import type { HoldRequest } from "~/booking/lib/types";

const TZ = "America/New_York";

function nextWeekday(daysAhead = 3): { y: number; m: number; d: number } {
  const day = new Date(Date.now() + daysAhead * 86_400_000);
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  return { y: day.getUTCFullYear(), m: day.getUTCMonth() + 1, d: day.getUTCDate() };
}
const slotAt = (hour: number, minute = 0, ahead = 3) => {
  const { y, m, d } = nextWeekday(ahead);
  return zonedWallTimeUtc(y, m, d, hour, minute, TZ);
};

let hostId: string;

async function makeUser(name: string, handle: string) {
  return (
    await prisma.user.create({
      data: { firstName: name, lastName: "Tester", daliEmail: `${handle}@example.edu`, handle, timeZone: TZ, daliMember: { create: {} } },
    })
  ).id;
}

async function makeLink(ownerId: string, input: Parameters<typeof createLink>[1]): Promise<LinkWithOwner> {
  const created = await createLink(ownerId, { minNoticeMin: 0, bufferMin: 0, ...input });
  if (!created.ok) throw new Error(JSON.stringify(created.failure));
  const row = await prisma.bookingLink.findUniqueOrThrow({
    where: { id: created.link.id },
    include: { owner: { select: OWNER_SELECT } },
  });
  return row as unknown as LinkWithOwner;
}

const req = (start: Date, email: string, durationMin = 30): HoldRequest => ({
  start: start.toISOString(),
  durationMin,
  name: "Guest",
  email,
  timezone: TZ,
});

const hold = (link: LinkWithOwner, start: Date, email: string, ip = `10.0.0.${Math.floor(Math.random() * 250)}`) =>
  holdSlot({ link, request: req(start, email), viewer: null, ip });

beforeEach(async () => {
  hostId = await makeUser("Ada", "ada");
});

describe("the double-book guard", () => {
  it("lets exactly one of many parallel holds win a one on one slot", async () => {
    const link = await makeLink(hostId, { title: "Intro", durations: [30] });
    const start = slotAt(10);
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => hold(link, start, `guest${i}@example.edu`)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    for (const loser of results.filter((r) => !r.ok)) {
      expect(["slot_taken", "slot_unavailable"]).toContain((loser as { error: string }).error);
    }
    expect(await prisma.booking.count({ where: { status: "Held" } })).toBe(1);
  });

  it("blocks the same time on two of the host's links", async () => {
    const a = await makeLink(hostId, { title: "Intro", durations: [30] });
    const b = await makeLink(hostId, { title: "Chat", durations: [30] });
    const start = slotAt(11);
    const results = await Promise.all([hold(a, start, "a@example.edu"), hold(b, start, "b@example.edu")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("blocks an overlapping slot of a different length", async () => {
    const link = await makeLink(hostId, { title: "Intro", durations: [30, 60] });
    expect((await hold(link, slotAt(14), "a@example.edu")).ok).toBe(true);
    const overlapping = await holdSlot({
      link,
      request: req(slotAt(13, 30), "b@example.edu", 60),
      viewer: null,
      ip: "10.1.1.1",
    });
    expect(overlapping).toMatchObject({ ok: false });
  });

  it("does not collide across different hosts", async () => {
    const otherHost = await makeUser("Grace", "grace");
    const a = await makeLink(hostId, { title: "Intro", durations: [30] });
    const b = await makeLink(otherHost, { title: "Intro", durations: [30] });
    const start = slotAt(10);
    const results = await Promise.all([hold(a, start, "a@example.edu"), hold(b, start, "a@example.edu")]);
    expect(results.every((r) => r.ok)).toBe(true);
  });

  it("fills office hours seats and no more under parallel holds", async () => {
    const link = await makeLink(hostId, { title: "Office hours", kind: "OfficeHours", seats: 3, durations: [30] });
    const start = slotAt(15);
    const results = await Promise.all(
      Array.from({ length: 7 }, (_, i) => hold(link, start, `guest${i}@example.edu`)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(await prisma.booking.count({ where: { linkId: link.id, status: "Held" } })).toBe(3);
  });

  it("frees the slot when a hold expires", async () => {
    const link = await makeLink(hostId, { title: "Intro", durations: [30] });
    const start = slotAt(10);
    const first = await hold(link, start, "a@example.edu");
    expect(first.ok).toBe(true);
    expect((await hold(link, start, "b@example.edu")).ok).toBe(false);
    await prisma.booking.updateMany({ data: { heldUntil: new Date(Date.now() - 1000) } });
    expect((await hold(link, start, "b@example.edu")).ok).toBe(true);
  });

  it("stops a day at its daily cap", async () => {
    const link = await makeLink(hostId, { title: "Intro", durations: [30], dailyCap: 2 });
    expect((await hold(link, slotAt(10), "a@example.edu")).ok).toBe(true);
    expect((await hold(link, slotAt(12), "b@example.edu")).ok).toBe(true);
    expect(await hold(link, slotAt(14), "c@example.edu")).toMatchObject({ ok: false });
  });
});

describe("caps counted in Postgres", () => {
  it("allows three upcoming bookings per email per link", async () => {
    const link = await makeLink(hostId, { title: "Intro", durations: [30] });
    for (const hour of [10, 11, 12]) {
      expect((await hold(link, slotAt(hour), "same@example.edu", "10.2.2.2")).ok).toBe(true);
    }
    expect(await hold(link, slotAt(13), "same@example.edu", "10.2.2.3")).toEqual({ ok: false, error: "too_many_upcoming" });
    expect((await hold(link, slotAt(13), "other@example.edu", "10.2.2.4")).ok).toBe(true);
  });

  it("allows ten hold attempts per IP per hour, shared across links", async () => {
    const link = await makeLink(hostId, { title: "Intro", durations: [30], maxDaysAhead: 60 });
    for (let i = 0; i < 10; i++) {
      const result = await hold(link, slotAt(9 + (i % 7), i < 7 ? 0 : 30), `g${i}@example.edu`, "10.3.3.3");
      expect(result.ok, `attempt ${i}`).toBe(true);
    }
    expect(await hold(link, slotAt(16), "late@example.edu", "10.3.3.3")).toEqual({ ok: false, error: "rate_limited" });
    expect((await hold(link, slotAt(16), "late@example.edu", "10.3.3.4")).ok).toBe(true);
  });
});

describe("unique slugs", () => {
  it("refuses a second link with the same slug for one owner", async () => {
    await makeLink(hostId, { title: "Intro", slug: "intro" });
    expect(await createLink(hostId, { title: "Another", slug: "intro" })).toEqual({
      ok: false,
      failure: { field: "slug", error: "slug_taken" },
    });
  });

  it("enforces it in the database, not just the app", async () => {
    await makeLink(hostId, { title: "Intro", slug: "intro" });
    await expect(
      prisma.bookingLink.create({ data: { ownerId: hostId, slug: "intro", title: "Dup", durations: [30] } }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("lets different owners use the same slug", async () => {
    const other = await makeUser("Grace", "grace");
    await makeLink(hostId, { title: "Intro", slug: "intro" });
    expect((await createLink(other, { title: "Intro", slug: "intro" })).ok).toBe(true);
  });

  it("resolves a renamed link's old slug", async () => {
    const { updateLink, resolveLink } = await import("~/booking/lib/links.server");
    const link = await makeLink(hostId, { title: "Intro", slug: "intro" });
    await updateLink(hostId, link.id, { slug: "hello" });
    expect(await resolveLink("ada", "intro")).toMatchObject({ found: true, renamedFrom: "intro" });
    expect(await resolveLink("ada", "hello")).toMatchObject({ found: true, renamedFrom: null });
  });
});
