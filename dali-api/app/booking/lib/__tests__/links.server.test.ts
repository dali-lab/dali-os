import { beforeEach, describe, expect, it, vi } from "vitest";

const p = vi.hoisted(() => ({
  bookingLink: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  booking: { groupBy: vi.fn() },
  user: { findUniqueOrThrow: vi.fn(), findFirst: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/db.server", () => ({ prisma: p, Prisma: {} }));
vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => true,
  getDownloadUrl: vi.fn(async (key: string) => `https://s3.example.com/${key}?signed`),
}));

import { emit } from "~/lib/events/emit.server";
import {
  createLink,
  duplicateLink,
  getHostLinkView,
  listHostLinks,
  listPublicLinks,
  resolveLink,
  setLinkPaused,
  toPublicLinkView,
  unavailableReason,
  updateLink,
} from "~/booking/lib/links.server";

const owner = {
  id: "u1",
  handle: "ada",
  firstName: "Ada",
  lastName: "Lovelace",
  photoUrl: null,
  timeZone: "America/New_York",
  email: "ada@example.edu",
  daliEmail: "ada@dali.example.edu",
  dartmouthEmail: null,
};

function row(over: Record<string, unknown> = {}) {
  return {
    id: "l1",
    ownerId: "u1",
    slug: "general",
    previousSlugs: [] as string[],
    title: "General meeting",
    description: null,
    kind: "OneOnOne",
    durations: [30],
    seats: 1,
    locationKind: "Meet",
    locationText: null,
    roomId: null,
    useWorkingHours: true,
    windows: [],
    minNoticeMin: 1440,
    maxDaysAhead: 60,
    bufferMin: 15,
    dailyCap: null,
    audience: "AnyoneWithLink",
    listed: false,
    artSalt: null,
    pausedAt: null,
    deletedAt: null,
    createdAt: new Date("2026-12-01T12:00:00Z"),
    updatedAt: new Date("2026-12-01T12:00:00Z"),
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  p.$transaction.mockImplementation(async (fn: (tx: typeof p) => unknown) => fn(p));
  p.user.findUniqueOrThrow.mockResolvedValue(owner);
  p.bookingLink.findMany.mockResolvedValue([]);
  p.booking.groupBy.mockResolvedValue([]);
  p.bookingLink.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row(data));
  p.bookingLink.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row(data));
});

describe("createLink", () => {
  it("makes a slug from the title and starts unlisted with the defaults", async () => {
    const r = await createLink("u1", { title: "General meeting" });
    expect(r.ok && r.link.slug).toBe("general-meeting");
    expect(p.bookingLink.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ownerId: "u1",
        slug: "general-meeting",
        listed: false,
        audience: "AnyoneWithLink",
        durations: [30],
        kind: "OneOnOne",
        seats: 1,
        locationKind: "Meet",
        minNoticeMin: 1440,
        maxDaysAhead: 60,
      }),
    });
  });

  it("numbers the slug when another link of the owner has it, including a renamed one", async () => {
    p.bookingLink.findMany.mockResolvedValue([{ slug: "other", previousSlugs: ["general-meeting"] }]);
    const r = await createLink("u1", { title: "General meeting" });
    expect(r.ok && r.link.slug).toBe("general-meeting-2");
  });

  it("rejects a taken or invalid explicit slug without writing", async () => {
    p.bookingLink.findMany.mockResolvedValue([{ slug: "intro", previousSlugs: [] }]);
    expect(await createLink("u1", { title: "x", slug: "intro" })).toEqual({
      ok: false,
      failure: { field: "slug", error: "slug_taken" },
    });
    expect(await createLink("u1", { title: "x", slug: "Not Ok" })).toEqual({
      ok: false,
      failure: { field: "slug", error: "invalid" },
    });
    expect(p.bookingLink.create).not.toHaveBeenCalled();
  });

  it("reports a lost slug race as slug_taken", async () => {
    p.bookingLink.create.mockRejectedValue({ code: "P2002", meta: { target: ["ownerId", "slug"] } });
    expect(await createLink("u1", { title: "x", slug: "intro" })).toEqual({
      ok: false,
      failure: { field: "slug", error: "slug_taken" },
    });
  });

  it("forces one seat on a one on one link and keeps seats on office hours", async () => {
    await createLink("u1", { title: "x1", kind: "OneOnOne", seats: 5 });
    expect(p.bookingLink.create).toHaveBeenLastCalledWith({ data: expect.objectContaining({ seats: 1 }) });
    await createLink("u1", { title: "x2", kind: "OfficeHours", seats: 5 });
    expect(p.bookingLink.create).toHaveBeenLastCalledWith({ data: expect.objectContaining({ seats: 5 }) });
  });

  it("requires custom windows when not using working hours", async () => {
    expect(await createLink("u1", { title: "x", useWorkingHours: false, windows: [] })).toEqual({
      ok: false,
      failure: { field: "windows", error: "invalid" },
    });
  });

  it("sorts and dedupes durations", async () => {
    await createLink("u1", { title: "x", durations: [60, 30, 30] });
    expect(p.bookingLink.create).toHaveBeenCalledWith({ data: expect.objectContaining({ durations: [30, 60] }) });
  });
});

describe("updateLink", () => {
  it("is owner-only and ignores deleted links", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row({ ownerId: "someone-else" }));
    expect(await updateLink("u1", "l1", { title: "New" })).toBeNull();
    p.bookingLink.findUnique.mockResolvedValue(row({ deletedAt: new Date() }));
    expect(await updateLink("u1", "l1", { title: "New" })).toBeNull();
    p.bookingLink.findUnique.mockResolvedValue(null);
    expect(await updateLink("u1", "l1", { title: "New" })).toBeNull();
    expect(p.bookingLink.update).not.toHaveBeenCalled();
  });

  it("keeps the old slug as a redirect when the slug changes", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row({ previousSlugs: ["older"] }));
    const r = await updateLink("u1", "l1", { slug: "intro" });
    expect(r && r.ok && r.link.slug).toBe("intro");
    expect(p.bookingLink.update).toHaveBeenCalledWith({
      where: { id: "l1" },
      data: expect.objectContaining({ slug: "intro", previousSlugs: ["older", "general"] }),
    });
  });

  it("drops a slug from the redirects when the link takes it back", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row({ slug: "intro", previousSlugs: ["general"] }));
    await updateLink("u1", "l1", { slug: "general" });
    expect(p.bookingLink.update).toHaveBeenCalledWith({
      where: { id: "l1" },
      data: expect.objectContaining({ slug: "general", previousSlugs: ["intro"] }),
    });
  });

  it("refuses a slug another link owns or used to own", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row());
    p.bookingLink.findMany.mockResolvedValue([{ slug: "other", previousSlugs: ["taken-before"] }]);
    for (const slug of ["other", "taken-before"]) {
      expect(await updateLink("u1", "l1", { slug })).toEqual({
        ok: false,
        failure: { field: "slug", error: "slug_taken" },
      });
    }
    expect(p.bookingLink.update).not.toHaveBeenCalled();
  });

  it("leaves the slug alone when it is unchanged and only writes the fields given", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row({ previousSlugs: ["older"] }));
    await updateLink("u1", "l1", { title: "Renamed", slug: "general" });
    const data = p.bookingLink.update.mock.calls[0][0].data;
    expect(data.slug).toBe("general");
    expect(data.previousSlugs).toEqual(["older"]);
    expect(data.title).toBe("Renamed");
    expect("listed" in data).toBe(false);
    expect("bufferMin" in data).toBe(false);
  });
});

describe("booking link events", () => {
  const actor = { kind: "member", userId: "u1" };

  it("emits created with the new id, and none when the slug race is lost", async () => {
    p.bookingLink.create.mockImplementationOnce(async ({ data }: { data: Record<string, unknown> }) => row({ ...data, id: "l9" }));
    await createLink("u1", { title: "General meeting" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
      type: "booking_link.created",
      entityId: "l9",
      actor,
      data: { duplicated: false },
    });
    vi.mocked(emit).mockClear();
    p.bookingLink.create.mockRejectedValueOnce({ code: "P2002" });
    expect(await createLink("u1", { title: "General meeting" })).toMatchObject({ ok: false });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits updated for an edit and for pause and resume, only for the owner", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row());
    await updateLink("u1", "l1", { title: "New" });
    expect(emit).toHaveBeenLastCalledWith(p, { type: "booking_link.updated", entityId: "l1", actor, data: { change: "edited" } });
    await setLinkPaused("u1", "l1", true);
    expect(emit).toHaveBeenLastCalledWith(p, expect.objectContaining({ data: { change: "paused" } }));
    await setLinkPaused("u1", "l1", false);
    expect(emit).toHaveBeenLastCalledWith(p, expect.objectContaining({ data: { change: "resumed" } }));
    vi.mocked(emit).mockClear();
    p.bookingLink.findUnique.mockResolvedValue(row({ ownerId: "other" }));
    await updateLink("u1", "l1", { title: "x" });
    await setLinkPaused("u1", "l1", true);
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits created as a duplicate", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row());
    await duplicateLink("u1", "l1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(p, expect.objectContaining({ type: "booking_link.created", data: { duplicated: true } }));
  });
});

describe("duplicateLink, pause and resume", () => {
  it("copies the settings under a -2 slug, unlisted and unpaused", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row({ listed: true, pausedAt: new Date(), artSalt: "x", bufferMin: 5 }));
    p.bookingLink.findMany.mockResolvedValue([{ slug: "general", previousSlugs: [] }]);
    const r = await duplicateLink("u1", "l1");
    expect(r && r.ok && r.link.slug).toBe("general-2");
    expect(p.bookingLink.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ slug: "general-2", listed: false, artSalt: null, bufferMin: 5, ownerId: "u1" }),
    });
    const data = p.bookingLink.create.mock.calls[0][0].data;
    expect("pausedAt" in data).toBe(false);
  });

  it("cannot duplicate someone else's link", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row({ ownerId: "other" }));
    expect(await duplicateLink("u1", "l1")).toBeNull();
  });

  it("pauses, keeping the first pause time, and resumes", async () => {
    const first = new Date("2026-12-01T00:00:00Z");
    p.bookingLink.findUnique.mockResolvedValue(row({ pausedAt: first }));
    await setLinkPaused("u1", "l1", true);
    expect(p.bookingLink.update).toHaveBeenLastCalledWith({ where: { id: "l1" }, data: { pausedAt: first } });
    await setLinkPaused("u1", "l1", false);
    expect(p.bookingLink.update).toHaveBeenLastCalledWith({ where: { id: "l1" }, data: { pausedAt: null } });
  });

  it("cannot pause someone else's link", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row({ ownerId: "other" }));
    expect(await setLinkPaused("u1", "l1", true)).toBeNull();
    expect(p.bookingLink.update).not.toHaveBeenCalled();
  });
});

describe("listing", () => {
  it("lists only the owner's undeleted links with their upcoming counts", async () => {
    p.bookingLink.findMany.mockResolvedValue([row()]);
    p.booking.groupBy.mockResolvedValue([
      { linkId: "l1", _count: { _all: 2 }, _min: { startTime: new Date("2026-12-08T15:00:00Z") } },
    ]);
    const links = await listHostLinks("u1");
    expect(p.bookingLink.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownerId: "u1", deletedAt: null } }),
    );
    expect(links[0]).toMatchObject({ upcomingCount: 2, nextBookingAt: "2026-12-08T15:00:00.000Z" });
    expect(links[0].url).toContain("/book/ada/general");
  });

  it("returns null for a link that is not the caller's", async () => {
    p.bookingLink.findUnique.mockResolvedValue(row({ ownerId: "other" }));
    expect(await getHostLinkView("u1", "l1")).toBeNull();
  });
});

describe("resolveLink", () => {
  beforeEach(() => p.user.findFirst.mockResolvedValue(owner));

  it("finds a link by its current slug", async () => {
    p.bookingLink.findFirst.mockResolvedValueOnce(row());
    const r = await resolveLink("ada", "general");
    expect(r).toMatchObject({ found: true, renamedFrom: null });
    expect(p.bookingLink.findFirst).toHaveBeenCalledWith({ where: { ownerId: "u1", slug: "general", deletedAt: null } });
  });

  it("falls back to a previous slug and reports the rename", async () => {
    p.bookingLink.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(row({ slug: "intro", previousSlugs: ["general"] }));
    const r = await resolveLink("ada", "general");
    expect(r).toMatchObject({ found: true, renamedFrom: "general" });
    expect(p.bookingLink.findFirst).toHaveBeenLastCalledWith({
      where: { ownerId: "u1", previousSlugs: { has: "general" }, deletedAt: null },
    });
  });

  it("does not find unknown hosts or slugs", async () => {
    p.bookingLink.findFirst.mockResolvedValue(null);
    expect(await resolveLink("ada", "nope")).toEqual({ found: false });
    p.user.findFirst.mockResolvedValue(null);
    expect(await resolveLink("ghost", "general")).toEqual({ found: false });
  });

  it("lists only listed, unpaused, undeleted links on the host page", async () => {
    p.user.findFirst.mockResolvedValue(owner);
    p.bookingLink.findMany.mockResolvedValue([row({ listed: true })]);
    const page = await listPublicLinks("ada");
    expect(p.bookingLink.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownerId: "u1", listed: true, deletedAt: null, pausedAt: null } }),
    );
    expect(page?.links[0].host.name).toBe("Ada Lovelace");
  });
});

describe("host photo", () => {
  const uploaded = { ...owner, photoUrl: "uploads/avatars/u1/a.webp" };

  it("gives guest pages a signed photo URL, not the stored key", async () => {
    p.user.findFirst.mockResolvedValue(uploaded);
    p.bookingLink.findFirst.mockResolvedValueOnce(row());
    const r = await resolveLink("ada", "general");
    expect(r.found && r.link.owner.photoUrl).toBe("https://s3.example.com/uploads/avatars/u1/a.webp?signed");
    p.bookingLink.findMany.mockResolvedValue([row({ listed: true })]);
    const page = await listPublicLinks("ada");
    expect(page?.host.photoUrl).toBe("https://s3.example.com/uploads/avatars/u1/a.webp?signed");
    expect(page?.links[0].host.photoUrl).toBe("https://s3.example.com/uploads/avatars/u1/a.webp?signed");
  });

  it("passes a pasted full URL through and leaves no photo as none", async () => {
    p.user.findFirst.mockResolvedValue({ ...owner, photoUrl: "https://example.com/ada.png" });
    p.bookingLink.findMany.mockResolvedValue([]);
    expect((await listPublicLinks("ada"))?.host.photoUrl).toBe("https://example.com/ada.png");
    p.user.findFirst.mockResolvedValue(owner);
    expect((await listPublicLinks("ada"))?.host.photoUrl).toBeNull();
  });
});

describe("views", () => {
  it("keeps the public link view narrow", () => {
    const view = toPublicLinkView(row() as never, owner);
    expect(Object.keys(view).sort()).toEqual(
      [
        "artSalt",
        "audience",
        "bookingPageUrl",
        "description",
        "durations",
        "host",
        "id",
        "kind",
        "locationKind",
        "locationText",
        "maxDaysAhead",
        "seats",
        "slug",
        "title",
      ].sort(),
    );
    expect(Object.keys(view.host).sort()).toEqual(["handle", "id", "name", "photoUrl", "timezone"]);
    expect(JSON.stringify(view)).not.toContain("ada@");
  });

  it("explains why a link is unavailable", () => {
    expect(unavailableReason({ pausedAt: null, deletedAt: null })).toBeNull();
    expect(unavailableReason({ pausedAt: new Date(), deletedAt: null })).toBe("paused");
    expect(unavailableReason({ pausedAt: new Date(), deletedAt: new Date() })).toBe("not_found");
  });
});
