import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => {
  const model = (...names: string[]) => Object.fromEntries(names.map((n) => [n, vi.fn()]));
  return {
    prisma: {
      educationOffering: model("findUnique", "findMany", "create", "update", "delete", "count"),
      educationSession: model("findUnique", "findFirst", "findMany", "create", "createManyAndReturn", "update", "delete", "deleteMany"),
      educationApplication: model("findMany", "groupBy", "count"),
      educationAnnouncement: model("count"),
      educationAttendance: model("count"),
      educationInviteCancellation: model("createMany"),
      emsCancellationReminder: model("create"),
      educationAssignment: model("findMany", "delete"),
      page: model("updateMany"),
      projectFile: model("updateMany"),
      educationSubmission: model("findMany"),
      instructorAssignment: model("deleteMany", "createMany", "findMany", "findFirst", "create"),
      term: model("findFirst"),
      user: model("upsert"),
      $transaction: vi.fn(),
    },
  };
});
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), currentTerm: vi.fn() }));
vi.mock("~/lib/promotion-notify.server", () => ({ notifyAdminsOfPromotion: vi.fn() }));
vi.mock("~/lib/photo", () => ({
  resolvePhotoUrl: vi.fn(async (raw: string | null) => (raw ? `resolved:${raw}` : null)),
}));
vi.mock("~/lib/dartmouth-people", () => ({ peopleByNetId: vi.fn() }));
vi.mock("~/lib/reference-cache.server", () => ({
  cachedTerms: vi.fn(async () => [
    { id: "t26w", code: "26W", startDate: new Date("2026-01-05"), endDate: new Date("2026-03-15") },
    { id: "t25f", code: "25F", startDate: new Date("2025-09-15"), endDate: new Date("2025-11-25") },
  ]),
}));
vi.mock("~/education/lib/access.server", () => ({
  isOfferingManager: vi.fn(),
  manageableOfferingIds: vi.fn(),
}));
vi.mock("~/education/lib/notifications.server", () => ({ notifyExternalInstructorInvite: vi.fn() }));
vi.mock("~/education/lib/application-form.server", () => ({ createOfferingApplicationForm: vi.fn() }));
vi.mock("~/education/lib/journey-link.server", () => ({ checkSessionJourneyModules: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit, emitMany } from "~/lib/events/emit.server";
import { isCore } from "~/lib/roles";
import { isOfferingManager, manageableOfferingIds } from "~/education/lib/access.server";
import { createOfferingApplicationForm } from "~/education/lib/application-form.server";
import { checkSessionJourneyModules } from "~/education/lib/journey-link.server";
import {
  runOfferingAction,
  registrationOpen,
  listCatalog,
  listMyApplications,
  listManageable,
  getOfferingDetail,
  getHomeEducationSummary,
} from "~/education/lib/offerings.server";

const p = prisma as any;
const offeringDb = p.educationOffering;
const sessionDb = p.educationSession;
const appDb = p.educationApplication;

function fd(fields: Record<string, string | string[]>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  }
  return f;
}

beforeEach(() => {
  vi.resetAllMocks();
  p.$transaction.mockImplementation(async (arg: unknown) =>
    typeof arg === "function" ? (arg as any)(p) : Promise.all(arg as Promise<unknown>[]),
  );
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isOfferingManager).mockResolvedValue(true);
  sessionDb.findMany.mockResolvedValue([]);
  offeringDb.update.mockResolvedValue({});
  for (const m of [appDb, p.educationAnnouncement, p.educationAttendance]) m.count.mockResolvedValue(0);
  vi.mocked(emit).mockResolvedValue(undefined);
  vi.mocked(emitMany).mockResolvedValue(undefined);
  sessionDb.createManyAndReturn.mockImplementation(async ({ data }: { data: unknown[] }) =>
    data.map((_, i) => ({ id: `s${i + 1}` })),
  );
});

const actor = (userId: string) => ({ kind: "member", userId });

describe("registrationOpen", () => {
  const o = {
    status: "Published" as const,
    registrationOpensAt: new Date("2026-09-01T00:00:00Z"),
    registrationClosesAt: new Date("2026-09-10T00:00:00Z"),
  };
  it("is open only while Published and inside the window (inclusive)", () => {
    expect(registrationOpen(o, new Date("2026-09-05T00:00:00Z"))).toBe(true);
    expect(registrationOpen(o, o.registrationOpensAt)).toBe(true);
    expect(registrationOpen(o, o.registrationClosesAt)).toBe(true);
    expect(registrationOpen(o, new Date("2026-08-31T23:59:59Z"))).toBe(false);
    expect(registrationOpen(o, new Date("2026-09-10T00:00:01Z"))).toBe(false);
    expect(registrationOpen({ ...o, status: "Draft" }, new Date("2026-09-05T00:00:00Z"))).toBe(false);
    expect(registrationOpen({ ...o, status: "Archived" }, new Date("2026-09-05T00:00:00Z"))).toBe(false);
  });
});

describe("runOfferingAction: create-offering", () => {
  const valid = {
    intent: "create-offering",
    type: "Miniseries",
    title: "  Design Basics ",
    capacity: "12",
    registrationOpensAt: "2026-09-01T09:00",
    registrationClosesAt: "2026-09-10T09:00",
    requiresReview: "true",
    iconEmoji: " 🎨 ",
    completionAmount: "75",
  };

  it("is Core-only", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(await runOfferingAction(fd(valid), "U")).toEqual({ error: "Core only", status: 403 });
    expect(offeringDb.create).not.toHaveBeenCalled();
  });

  it.each([
    [{ type: "Seminar" }, "Invalid type"],
    [{ title: "  " }, "Title is required"],
    [{ capacity: "0" }, "Capacity must be a positive integer"],
    [{ capacity: "2.5" }, "Capacity must be a positive integer"],
    [{ capacity: "abc" }, "Capacity must be a positive integer"],
    [{ registrationOpensAt: "" }, "Registration dates are required"],
    [{ registrationClosesAt: "" }, "Registration dates are required"],
    [
      { registrationOpensAt: "2026-09-10T09:00", registrationClosesAt: "2026-09-10T09:00" },
      "Registration must open before it closes",
    ],
  ])("rejects %o", async (override, error) => {
    expect(await runOfferingAction(fd({ ...valid, ...override }), "U")).toEqual({ error, status: 400 });
    expect(offeringDb.create).not.toHaveBeenCalled();
  });

  it("creates a Draft with the trimmed fields, completion rule, description doc, form and audit", async () => {
    offeringDb.create.mockResolvedValue({ id: "off-9" });
    expect(await runOfferingAction(fd(valid), "U-Ada")).toEqual({ ok: true, id: "off-9" });
    const data = offeringDb.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      type: "Miniseries",
      title: "Design Basics",
      iconEmoji: "🎨",
      capacity: 12,
      requiresReview: true,
      status: "Draft",
      completionThreshold: 0.75,
      completionMinSessions: null,
    });
    expect(data.registrationOpensAt).toBeInstanceOf(Date);
    expect(data.registrationOpensAt < data.registrationClosesAt).toBe(true);
    expect(offeringDb.update).toHaveBeenCalledWith({
      where: { id: "off-9" },
      data: { descriptionDocId: "eduoffering:off-9:description" },
    });
    expect(createOfferingApplicationForm).toHaveBeenCalledWith("off-9", "U-Ada");
    expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
      type: "education.offering.created",
      entityId: "off-9",
      actor: actor("U-Ada"),
      data: { type: "Miniseries", clonedFromId: null },
      request: undefined,
      auditMetadata: { title: "Design Basics" },
    });
  });

  it("treats an unchecked review box as auto-approve and ignores completion rules for workshops", async () => {
    offeringDb.create.mockResolvedValue({ id: "off-9" });
    const { requiresReview: _r, ...rest } = valid;
    await runOfferingAction(fd({ ...rest, type: "Workshop", iconEmoji: "" }), "U");
    const data = offeringDb.create.mock.calls[0][0].data;
    expect(data.requiresReview).toBe(false);
    expect(data.iconEmoji).toBeNull();
    expect(data).not.toHaveProperty("completionThreshold");
    expect(data).not.toHaveProperty("completionMinSessions");
  });
});

describe("runOfferingAction: preamble", () => {
  it("requires offeringId", async () => {
    expect(await runOfferingAction(fd({ intent: "update-offering" }), "U")).toEqual({
      error: "offeringId is required",
      status: 400,
    });
  });

  it("404s on an unknown offering", async () => {
    offeringDb.findUnique.mockResolvedValue(null);
    expect(await runOfferingAction(fd({ intent: "update-offering", offeringId: "x" }), "U")).toEqual({
      error: "Offering not found",
      status: 404,
    });
  });

  it("403s non-managers before touching anything", async () => {
    offeringDb.findUnique.mockResolvedValue({ id: "o1", type: "Workshop", status: "Draft", sessions: [] });
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    expect(await runOfferingAction(fd({ intent: "add-session", offeringId: "o1", datetime: "2026-09-01T10:00" }), "U")).toEqual({
      error: "Forbidden",
      status: 403,
    });
    expect(sessionDb.create).not.toHaveBeenCalled();
  });

  it("rejects an unknown intent", async () => {
    offeringDb.findUnique.mockResolvedValue({ id: "o1", type: "Workshop", status: "Draft", sessions: [] });
    expect(await runOfferingAction(fd({ intent: "nope", offeringId: "o1" }), "U")).toEqual({
      error: "Unknown intent",
      status: 400,
    });
  });

  it.each(["duplicate-offering", "delete-offering", "set-instructors", "remove-external-instructor"])(
    "%s needs Core even for an offering manager",
    async (intent) => {
      offeringDb.findUnique.mockResolvedValue({ id: "o1", type: "Workshop", status: "Draft", sessions: [] });
      vi.mocked(isCore).mockResolvedValue(false);
      expect(await runOfferingAction(fd({ intent, offeringId: "o1", userId: "u" }), "U")).toEqual({
        error: "Core only",
        status: 403,
      });
      expect(offeringDb.create).not.toHaveBeenCalled();
      expect(offeringDb.delete).not.toHaveBeenCalled();
      expect(p.instructorAssignment.deleteMany).not.toHaveBeenCalled();
    },
  );
});

describe("runOfferingAction: update-offering", () => {
  const valid = {
    intent: "update-offering",
    offeringId: "o1",
    title: " New title ",
    capacity: "20",
    registrationOpensAt: "2026-09-01T09:00",
    registrationClosesAt: "2026-09-10T09:00",
    calendarEmail: " cal@example.edu ",
    iconEmoji: "",
    completionAmount: "3",
    completionMode: "sessions",
  };
  const load = (type: string) =>
    offeringDb.findUnique.mockResolvedValue({ id: "o1", type, status: "Draft", title: "Old", sessions: [] });

  it.each([
    [{ title: "" }, "Title is required"],
    [{ capacity: "-1" }, "Capacity must be a positive integer"],
    [{ registrationOpensAt: "" }, "Registration dates are required"],
    [
      { registrationOpensAt: "2026-09-11T09:00" },
      "Registration must open before it closes",
    ],
  ])("rejects %o", async (override, error) => {
    load("Miniseries");
    expect(await runOfferingAction(fd({ ...valid, ...override }), "U")).toEqual({ error, status: 400 });
    expect(offeringDb.update).not.toHaveBeenCalled();
  });

  it("writes trimmed fields and a sessions-based completion rule for multi-session types", async () => {
    load("Miniseries");
    expect(await runOfferingAction(fd(valid), "U-Ada")).toEqual({ ok: true, id: "o1" });
    const call = offeringDb.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: "o1" });
    expect(call.data).toMatchObject({
      title: "New title",
      capacity: 20,
      iconEmoji: null,
      requiresReview: false,
      calendarEmail: "cal@example.edu",
      completionMinSessions: 3,
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
      type: "education.offering.updated",
      entityId: "o1",
      actor: actor("U-Ada"),
      data: { fields: expect.arrayContaining(["title", "capacity", "completionMinSessions"]) },
      request: undefined,
    });
  });

  it("does not touch the completion rule of a workshop", async () => {
    load("Workshop");
    await runOfferingAction(fd(valid), "U");
    const data = offeringDb.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("completionMinSessions");
    expect(data).not.toHaveProperty("completionThreshold");
  });
});

describe("runOfferingAction: cover and photos", () => {
  const update = {
    intent: "update-offering",
    offeringId: "o1",
    title: "T",
    capacity: "20",
    registrationOpensAt: "2026-09-01T09:00",
    registrationClosesAt: "2026-09-10T09:00",
  };
  beforeEach(() => {
    offeringDb.findUnique.mockResolvedValue({ id: "o1", type: "Workshop", status: "Draft", title: "Old", sessions: [] });
  });

  it.each([
    ["pattern:dots", "pattern:dots"],
    ["uploads/offering-covers/abc.png", "uploads/offering-covers/abc.png"],
    ["", null],
  ])("saves a cover of %j", async (coverUrl, saved) => {
    expect(await runOfferingAction(fd({ ...update, coverUrl }), "U")).toEqual({ ok: true, id: "o1" });
    expect(offeringDb.update.mock.calls[0][0].data.coverUrl).toBe(saved);
  });

  it("rejects a cover outside the offering covers folder", async () => {
    expect(
      await runOfferingAction(fd({ ...update, coverUrl: "uploads/project-images/p1/x.png" }), "U"),
    ).toEqual({ error: "Invalid cover", status: 400 });
    expect(offeringDb.update).not.toHaveBeenCalled();
  });

  it("leaves the cover and emoji alone when the form doesn't send them", async () => {
    await runOfferingAction(fd(update), "U");
    const data = offeringDb.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("coverUrl");
    expect(data).not.toHaveProperty("iconEmoji");
  });

  it("rejects a cover on create too", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const created = await runOfferingAction(
      fd({
        intent: "create-offering",
        type: "Workshop",
        title: "T",
        capacity: "10",
        registrationOpensAt: "2026-09-01T09:00",
        registrationClosesAt: "2026-09-10T09:00",
        coverUrl: "https://example.com/x.png",
      }),
      "U",
    );
    expect(created).toEqual({ error: "Invalid cover", status: 400 });
    expect(offeringDb.create).not.toHaveBeenCalled();
  });

  it("saves the photo list in order for a manager", async () => {
    const keys = ["uploads/offering-photos/a.png", "uploads/offering-photos/b.png"];
    expect(await runOfferingAction(fd({ intent: "set-photos", offeringId: "o1", photoKey: keys }), "U")).toEqual({
      ok: true,
      id: "o1",
    });
    expect(offeringDb.update.mock.calls[0][0]).toEqual({ where: { id: "o1" }, data: { photoKeys: keys } });
  });

  it("clears the photos when none are sent", async () => {
    await runOfferingAction(fd({ intent: "set-photos", offeringId: "o1" }), "U");
    expect(offeringDb.update.mock.calls[0][0].data).toEqual({ photoKeys: [] });
  });

  it("rejects photos outside the offering photos folder, and more than 20", async () => {
    expect(
      await runOfferingAction(fd({ intent: "set-photos", offeringId: "o1", photoKey: ["uploads/other/x.png"] }), "U"),
    ).toEqual({ error: "Invalid photo", status: 400 });
    const many = Array.from({ length: 21 }, (_, i) => `uploads/offering-photos/${i}.png`);
    expect(await runOfferingAction(fd({ intent: "set-photos", offeringId: "o1", photoKey: many }), "U")).toEqual({
      error: "Up to 20 photos",
      status: 400,
    });
    expect(offeringDb.update).not.toHaveBeenCalled();
  });

  it("refuses photos from someone who doesn't manage the offering", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    expect(
      await runOfferingAction(fd({ intent: "set-photos", offeringId: "o1", photoKey: ["uploads/offering-photos/a.png"] }), "U"),
    ).toEqual({ error: "Forbidden", status: 403 });
    expect(offeringDb.update).not.toHaveBeenCalled();
  });
});

describe("runOfferingAction: set-status", () => {
  const load = (status: string, extra: Record<string, unknown> = {}) =>
    offeringDb.findUnique.mockResolvedValue({
      id: "o1",
      type: "Workshop",
      title: "T",
      status,
      sessions: [{ id: "s1" }],
      registrationOpensAt: new Date("2026-09-01T00:00:00Z"),
      registrationClosesAt: new Date("2026-09-10T00:00:00Z"),
      ...extra,
    });
  const go = (status: string) =>
    runOfferingAction(fd({ intent: "set-status", offeringId: "o1", status }), "U-Ada");

  it("rejects an unknown status", async () => {
    load("Draft");
    expect(await go("Closed")).toEqual({ error: "Invalid status", status: 400 });
  });

  it.each([
    ["Draft", "Archived"],
    ["Draft", "Draft"],
    ["Published", "Published"],
    ["Archived", "Draft"],
  ])("blocks %s -> %s", async (from, to) => {
    load(from);
    expect(await go(to)).toEqual({ error: `Cannot move from ${from} to ${to}`, status: 400 });
    expect(offeringDb.update).not.toHaveBeenCalled();
  });

  it("will not publish without sessions", async () => {
    load("Draft", { sessions: [] });
    expect(await go("Published")).toEqual({
      error: "Add at least one session before publishing",
      status: 400,
    });
  });

  it("will not publish with an inverted registration window", async () => {
    load("Draft", { registrationClosesAt: new Date("2026-08-01T00:00:00Z") });
    const res = await go("Published");
    expect(res).toEqual({
      error: "Fix before publishing: registration must open before it closes",
      status: 400,
    });
    expect(offeringDb.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "Published" } }),
    );
  });

  it("publishes, refreshing dates first, and audits the transition", async () => {
    load("Draft");
    expect(await go("Published")).toEqual({ ok: true, id: "o1" });
    expect(sessionDb.findMany).toHaveBeenCalled();
    expect(offeringDb.update).toHaveBeenLastCalledWith({ where: { id: "o1" }, data: { status: "Published" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
      type: "education.offering.status_changed",
      entityId: "o1",
      actor: actor("U-Ada"),
      data: { from: "Draft", to: "Published" },
      request: undefined,
    });
  });

  it("allows unpublishing and archiving a Published offering, and re-publishing an Archived one", async () => {
    load("Published");
    expect((await go("Draft")).hasOwnProperty("ok")).toBe(true);
    expect((await go("Archived")).hasOwnProperty("ok")).toBe(true);
    load("Archived");
    expect((await go("Published")).hasOwnProperty("ok")).toBe(true);
  });
});

describe("runOfferingAction: update-offering calendar email", () => {
  const fields = {
    intent: "update-offering",
    offeringId: "o1",
    title: "T",
    capacity: "20",
    registrationOpensAt: "2026-09-01T09:00",
    registrationClosesAt: "2026-09-10T09:00",
  };
  beforeEach(() => void offeringDb.findUnique.mockResolvedValue({ id: "o1", type: "Workshop", status: "Draft", title: "Old", sessions: [] }));

  it("keeps the saved address when the form doesn't send one, and clears it when it sends a blank", async () => {
    await runOfferingAction(fd(fields), "U");
    expect(offeringDb.update.mock.calls[0]![0].data).not.toHaveProperty("calendarEmail");
    await runOfferingAction(fd({ ...fields, calendarEmail: " " }), "U");
    expect(offeringDb.update.mock.calls[1]![0].data.calendarEmail).toBeNull();
  });
});

describe("runOfferingAction: close-sign-up", () => {
  const hour = 3_600_000;
  const load = (over: Record<string, unknown> = {}) =>
    offeringDb.findUnique.mockResolvedValue({
      id: "o1",
      status: "Published",
      title: "T",
      sessions: [],
      registrationOpensAt: new Date(Date.now() - hour),
      registrationClosesAt: new Date(Date.now() + hour),
      ...over,
    });
  const close = () => runOfferingAction(fd({ intent: "close-sign-up", offeringId: "o1" }), "U");

  it("moves the closing time to now", async () => {
    load();
    expect(await close()).toEqual({ ok: true, id: "o1" });
    const { data } = offeringDb.update.mock.calls[0]![0];
    expect(Object.keys(data)).toEqual(["registrationClosesAt"]);
    expect(Math.abs(data.registrationClosesAt.getTime() - Date.now())).toBeLessThan(5000);
  });

  it("does nothing when sign-up already closed", async () => {
    load({ registrationClosesAt: new Date(Date.now() - 1000) });
    expect(await close()).toEqual({ ok: true, id: "o1" });
    expect(offeringDb.update).not.toHaveBeenCalled();
  });

  it.each([{ status: "Draft" }, { registrationOpensAt: new Date(Date.now() + hour / 2) }])("refuses when sign-up isn't open: %o", async (over) => {
    load(over);
    expect(await close()).toMatchObject({ status: 400 });
    expect(offeringDb.update).not.toHaveBeenCalled();
  });

  it("is for the people who run it", async () => {
    load();
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    expect(await close()).toMatchObject({ status: 403 });
  });
});

describe("runOfferingAction: delete-offering", () => {
  it("only deletes Drafts", async () => {
    offeringDb.findUnique.mockResolvedValue({ id: "o1", status: "Published", title: "T", sessions: [] });
    expect(await runOfferingAction(fd({ intent: "delete-offering", offeringId: "o1" }), "U")).toEqual({
      error: "Only a draft can be deleted",
      status: 400,
    });
    expect(offeringDb.delete).not.toHaveBeenCalled();
  });

  it("refuses when someone signs up between the check and the delete", async () => {
    offeringDb.findUnique.mockResolvedValue({ id: "o1", status: "Draft", type: "Workshop", title: "T", sessions: [] });
    offeringDb.delete.mockRejectedValueOnce(Object.assign(new Error("fk"), { code: "P2003" }));
    expect(await runOfferingAction(fd({ intent: "delete-offering", offeringId: "o1" }), "U")).toMatchObject({ status: 400 });
    offeringDb.delete.mockRejectedValueOnce(new Error("db down"));
    await expect(runOfferingAction(fd({ intent: "delete-offering", offeringId: "o1" }), "U")).rejects.toThrow("db down");
  });

  it("removes instructors and sessions with the offering, then audits", async () => {
    offeringDb.findUnique.mockResolvedValue({ id: "o1", status: "Draft", type: "Workshop", title: "T", sessions: [] });
    expect(await runOfferingAction(fd({ intent: "delete-offering", offeringId: "o1" }), "U-Ada")).toEqual({ ok: true });
    expect(p.instructorAssignment.deleteMany).toHaveBeenCalledWith({ where: { offeringId: "o1" } });
    expect(sessionDb.deleteMany).toHaveBeenCalledWith({ where: { offeringId: "o1" } });
    expect(offeringDb.delete).toHaveBeenCalledWith({ where: { id: "o1" } });
    expect(p.educationInviteCancellation.createMany).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
      type: "education.offering.deleted",
      entityId: "o1",
      actor: actor("U-Ada"),
      data: { type: "Workshop" },
      request: undefined,
      auditMetadata: { title: "T" },
    });
  });
});

describe("runOfferingAction: delete-offering invites", () => {
  it("queues calendar invites of a draft that was published before", async () => {
    offeringDb.findUnique.mockResolvedValue({ id: "o1", status: "Draft", type: "Workshop", title: "T", sessions: [] });
    sessionDb.findMany.mockResolvedValue([{ inviteEventId: "ev1" }, { inviteEventId: "ev2" }]);
    await runOfferingAction(fd({ intent: "delete-offering", offeringId: "o1" }), "U-Ada");
    expect(sessionDb.findMany).toHaveBeenCalledWith({
      where: { offeringId: "o1", inviteEventId: { not: null } },
      select: { inviteEventId: true },
    });
    expect(p.educationInviteCancellation.createMany).toHaveBeenCalledWith({
      data: [{ eventId: "ev1" }, { eventId: "ev2" }],
      skipDuplicates: true,
    });
  });
});

describe("runOfferingAction: sessions", () => {
  beforeEach(() => {
    offeringDb.findUnique.mockResolvedValue({ id: "o1", type: "Miniseries", status: "Draft", title: "T", sessions: [] });
  });
  const run = (fields: Record<string, string | string[]>) =>
    runOfferingAction(fd({ offeringId: "o1", ...fields }), "U-Ada");

  describe("add-session", () => {
    it("requires a start and an end, and rejects an end that is not after the start", async () => {
      expect(await run({ intent: "add-session" })).toEqual({ error: "Session date/time is required", status: 400 });
      expect(await run({ intent: "add-session", datetime: "2026-09-01T10:00" })).toEqual({ error: "Session end time is required", status: 400 });
      for (const datetime of ["2026-09-01T11:59 PM", "2026-09-01 garbage"]) {
        expect(await run({ intent: "add-session", datetime, endsAt: "2026-09-02T10:00" })).toEqual({ error: "Session date/time is required", status: 400 });
      }
      expect(
        await run({ intent: "add-session", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T10:00" }),
      ).toEqual({ error: "Session end must be after its start", status: 400 });
      expect(sessionDb.create).not.toHaveBeenCalled();
    });

    it("appends after the highest sequence, trims text, and recomputes dates", async () => {
      sessionDb.findFirst.mockResolvedValue({ sequence: 4 });
      sessionDb.create.mockResolvedValue({ id: "s9" });
      expect(
        await run({
          intent: "add-session",
          datetime: "2026-09-01T10:00",
          endsAt: "2026-09-01T11:00",
          title: " Kickoff ",
          location: "",
          notes: " bring laptop ",
        }),
      ).toEqual({ ok: true, id: "s9" });
      const data = sessionDb.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ offeringId: "o1", sequence: 5, title: "Kickoff", location: null, notes: "bring laptop" });
      expect(data.endsAt.getTime() - data.datetime.getTime()).toBe(3600_000);
      expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
        type: "education.session.created",
        entityId: "s9",
        actor: actor("U-Ada"),
        data: { offeringId: "o1" },
        request: undefined,
      });
      expect(sessionDb.findMany).toHaveBeenCalled();
    });

    it("starts at sequence 1 for an empty offering", async () => {
      sessionDb.findFirst.mockResolvedValue(null);
      sessionDb.create.mockResolvedValue({ id: "s1" });
      await run({ intent: "add-session", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T11:00" });
      expect(sessionDb.create.mock.calls[0][0].data.sequence).toBe(1);
    });

    it("expands a repeat into one session per occurrence, numbered in order and keeping the ET wall time", async () => {
      sessionDb.findFirst.mockResolvedValue({ sequence: 2 });
      const result = await run({
        intent: "add-session",
        datetime: "2026-10-28T18:30",
        endsAt: "2026-10-28T20:00",
        title: "Studio",
        location: "Sudikoff 007",
        recordingUrl: " https://rec.example/x ",
        recurrence: "RRULE:FREQ=WEEKLY;COUNT=3",
      });
      expect(result).toEqual({ ok: true, id: "s1", count: 3 });
      expect(sessionDb.create).not.toHaveBeenCalled();
      const rows = sessionDb.createManyAndReturn.mock.calls[0][0].data;
      expect(rows.map((r: { sequence: number }) => r.sequence)).toEqual([3, 4, 5]);
      expect(rows.map((r: { datetime: Date }) => r.datetime.toISOString())).toEqual([
        "2026-10-28T22:30:00.000Z",
        "2026-11-04T23:30:00.000Z",
        "2026-11-11T23:30:00.000Z",
      ]);
      for (const r of rows) {
        expect(r).toMatchObject({ offeringId: "o1", title: "Studio", location: "Sudikoff 007", recordingUrl: "https://rec.example/x" });
        expect(r.endsAt.getTime() - r.datetime.getTime()).toBe(90 * 60_000);
      }
      expect(emitMany).toHaveBeenCalledOnce();
      expect(vi.mocked(emitMany).mock.calls[0][1]).toHaveLength(3);
      expect(emit).not.toHaveBeenCalled();
    });

    it("rejects a repeat that produces no sessions", async () => {
      expect(
        await run({ intent: "add-session", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T11:00", recurrence: "FREQ=HOURLY" }),
      ).toEqual({ error: "That repeat doesn't produce any sessions", status: 400 });
      expect(sessionDb.createManyAndReturn).not.toHaveBeenCalled();
      expect(sessionDb.create).not.toHaveBeenCalled();
    });
  });

  describe("generate-sessions (weekday mode)", () => {
    beforeEach(() => sessionDb.findFirst.mockResolvedValue({ sequence: 2 }));
    const gen = (over: Record<string, string | string[]> = {}) =>
      run({
        intent: "generate-sessions",
        weekdays: ["1", "3"],
        startDate: "2026-09-02", // a Wednesday
        startTime: "14:00",
        endTime: "15:30",
        weeks: "2",
        ...over,
      });
    const rows = () => sessionDb.createManyAndReturn.mock.calls[0][0].data as any[];

    it("requires a well-formed start date and time", async () => {
      expect(await gen({ startDate: "9/2/2026" })).toEqual({ error: "Start date is required", status: 400 });
      expect(await gen({ startTime: "2pm" })).toEqual({ error: "Start time is required", status: 400 });
      expect(sessionDb.createManyAndReturn).not.toHaveBeenCalled();
    });

    it("creates every selected weekday for each week, in order, numbered after the existing sessions", async () => {
      expect(await gen()).toEqual({ ok: true });
      // From Wed Sep 2: Mon Sep 7, Wed Sep 2 (week 0); Mon Sep 14, Wed Sep 9 (week 1). Sorted by date.
      const days = rows().map((r) => r.datetime.toISOString().slice(0, 10));
      expect(days).toEqual(["2026-09-02", "2026-09-07", "2026-09-09", "2026-09-14"]);
      expect(rows().map((r) => r.sequence)).toEqual([3, 4, 5, 6]);
      expect(rows().every((r) => r.offeringId === "o1")).toBe(true);
      expect(rows()[0].endsAt.getTime() - rows()[0].datetime.getTime()).toBe(90 * 60_000);
      expect(emitMany).toHaveBeenCalledExactlyOnceWith(
        p,
        ["s1", "s2", "s3", "s4"].map((id) => ({
          type: "education.session.created",
          entityId: id,
          actor: actor("U-Ada"),
          data: { offeringId: "o1" },
          request: undefined,
        })),
      );
    });

    it("ignores out-of-range weekdays and de-dupes repeats", async () => {
      await gen({ weekdays: ["3", "3", "9", "x"], weeks: "1" });
      expect(rows()).toHaveLength(1);
    });

    it("requires an end time after the start time", async () => {
      const error = { error: "End time is required and must be after the start time", status: 400 };
      expect(await gen({ endTime: "" })).toEqual(error);
      expect(await gen({ endTime: "13:00" })).toEqual(error);
      expect(sessionDb.createManyAndReturn).not.toHaveBeenCalled();
    });

    it("clamps weeks to 26", async () => {
      await gen({ weekdays: ["3"], weeks: "100" });
      expect(rows()).toHaveLength(26);
    });

    it("clamps a non-positive or junk week count to 1", async () => {
      await gen({ weekdays: ["3"], weeks: "0" });
      expect(rows()).toHaveLength(1);
    });

    it("caps one batch at 60 sessions", async () => {
      await gen({ weekdays: ["0", "1", "2", "3", "4", "5", "6"], weeks: "26" });
      expect(rows()).toHaveLength(60);
    });
  });

  describe("generate-sessions (interval mode)", () => {
    it("requires a start and clamps count and interval to 30", async () => {
      expect(await run({ intent: "generate-sessions" })).toEqual({
        error: "Start date/time is required",
        status: 400,
      });
      sessionDb.findFirst.mockResolvedValue(null);
      await run({ intent: "generate-sessions", startDatetime: "2026-09-01T10:00", count: "99", intervalDays: "99", durationMinutes: "60" });
      const data = sessionDb.createManyAndReturn.mock.calls[0][0].data as any[];
      expect(data).toHaveLength(30);
      const gap = data[1].datetime.getTime() - data[0].datetime.getTime();
      expect(Math.round(gap / 86_400_000)).toBe(30);
    });
  });

  describe("add-session journey modules", () => {
    it("links the chosen modules to the new session", async () => {
      vi.mocked(checkSessionJourneyModules).mockResolvedValue({ ids: ["m1", "m2"] });
      sessionDb.findFirst.mockResolvedValue(null);
      sessionDb.create.mockResolvedValue({ id: "s1" });
      await run({ intent: "add-session", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T11:00", journeyModulesField: "1", journeyModuleId: ["m1", "m2"] });
      expect(checkSessionJourneyModules).toHaveBeenCalledWith("o1", ["m1", "m2"]);
      expect(sessionDb.create.mock.calls[0][0].data.journeyModuleIds).toEqual(["m1", "m2"]);
    });

    it("links the modules to every repeat", async () => {
      vi.mocked(checkSessionJourneyModules).mockResolvedValue({ ids: ["m1"] });
      sessionDb.findFirst.mockResolvedValue(null);
      sessionDb.createManyAndReturn.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);
      await run({
        intent: "add-session",
        datetime: "2026-10-28T18:30",
        endsAt: "2026-10-28T20:00",
        recurrence: "RRULE:FREQ=WEEKLY;COUNT=2",
        journeyModulesField: "1",
        journeyModuleId: "m1",
      });
      const rows = sessionDb.createManyAndReturn.mock.calls[0][0].data;
      expect(rows.map((r: { journeyModuleIds: string[] }) => r.journeyModuleIds)).toEqual([["m1"], ["m1"]]);
    });

    it("refuses modules that fail the journey check and creates nothing", async () => {
      vi.mocked(checkSessionJourneyModules).mockResolvedValue({ error: "That module isn't in this offering's journey.", status: 400 });
      expect(
        await run({ intent: "add-session", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T11:00", journeyModulesField: "1", journeyModuleId: "nope" }),
      ).toEqual({ error: "That module isn't in this offering's journey.", status: 400 });
      expect(sessionDb.create).not.toHaveBeenCalled();
    });

    it("leaves modules alone when the form has no module field", async () => {
      sessionDb.findFirst.mockResolvedValue(null);
      sessionDb.create.mockResolvedValue({ id: "s1" });
      await run({ intent: "add-session", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T11:00" });
      expect(checkSessionJourneyModules).not.toHaveBeenCalled();
      expect(sessionDb.create.mock.calls[0][0].data).not.toHaveProperty("journeyModuleIds");
    });
  });

  describe("update-session", () => {
    const upd = (over: Record<string, string> = {}) =>
      run({ intent: "update-session", sessionId: "s1", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T11:00", ...over });

    it("404s when the session belongs to a different offering", async () => {
      sessionDb.findUnique.mockResolvedValue({ offeringId: "other" });
      expect(await upd()).toEqual({ error: "Session not found", status: 404 });
      sessionDb.findUnique.mockResolvedValue(null);
      expect(await upd()).toEqual({ error: "Session not found", status: 404 });
      expect(sessionDb.update).not.toHaveBeenCalled();
    });

    it("validates start and end", async () => {
      sessionDb.findUnique.mockResolvedValue({ offeringId: "o1" });
      expect(await upd({ datetime: "" })).toEqual({ error: "Session date/time is required", status: 400 });
      expect(await upd({ endsAt: "" })).toEqual({ error: "Session end time is required", status: 400 });
      expect(await upd({ endsAt: "2026-09-01T09:00" })).toEqual({
        error: "Session end must be after its start",
        status: 400,
      });
    });

    it("saves the edit with blanks as null and recomputes the offering dates", async () => {
      sessionDb.findUnique.mockResolvedValue({ offeringId: "o1" });
      expect(await upd({ title: " ", recordingUrl: " https://zoom.example/rec " })).toEqual({ ok: true, id: "s1", removedReservations: [] });
      const call = sessionDb.update.mock.calls[0][0];
      expect(call.where).toEqual({ id: "s1" });
      expect(call.data).toMatchObject({
        title: null,
        location: null,
        notes: null,
        recordingUrl: "https://zoom.example/rec",
      });
      expect(sessionDb.findMany).toHaveBeenCalled();
    });

    it("replaces the session's modules, including clearing them all", async () => {
      sessionDb.findUnique.mockResolvedValue({ offeringId: "o1" });
      vi.mocked(checkSessionJourneyModules).mockResolvedValue({ ids: [] });
      expect(await upd({ journeyModulesField: "1" })).toEqual({ ok: true, id: "s1", removedReservations: [] });
      expect(checkSessionJourneyModules).toHaveBeenCalledWith("o1", []);
      expect(sessionDb.update.mock.calls[0][0].data.journeyModuleIds).toEqual([]);
      expect(emit).toHaveBeenCalledWith(p, expect.objectContaining({
        type: "education.session.updated",
        data: expect.objectContaining({ fields: expect.arrayContaining(["journeyModuleIds"]) }),
      }));
    });

    it("refuses modules that fail the journey check and saves nothing", async () => {
      sessionDb.findUnique.mockResolvedValue({ offeringId: "o1" });
      vi.mocked(checkSessionJourneyModules).mockResolvedValue({ error: "Pair a journey with this offering first.", status: 400 });
      expect(await upd({ journeyModulesField: "1", journeyModuleId: "m1" })).toEqual({
        error: "Pair a journey with this offering first.",
        status: 400,
      });
      expect(sessionDb.update).not.toHaveBeenCalled();
    });

    it("keeps the session's modules when the form has no module field", async () => {
      sessionDb.findUnique.mockResolvedValue({ offeringId: "o1" });
      await upd();
      expect(checkSessionJourneyModules).not.toHaveBeenCalled();
      expect(sessionDb.update.mock.calls[0][0].data).not.toHaveProperty("journeyModuleIds");
    });
  });

  describe("delete-session", () => {
    const del = () => run({ intent: "delete-session", sessionId: "s1" });

    it("404s for a session in another offering", async () => {
      sessionDb.findUnique.mockResolvedValue({ offeringId: "other", _count: { attendances: 0 }, assignments: [] });
      expect(await del()).toEqual({ error: "Session not found", status: 404 });
      expect(sessionDb.delete).not.toHaveBeenCalled();
    });

    it("refuses once attendance has been recorded", async () => {
      sessionDb.findUnique.mockResolvedValue({ offeringId: "o1", _count: { attendances: 3 }, assignments: [] });
      expect(await del()).toEqual({
        error: "This session has attendance records and can't be deleted",
        status: 400,
      });
      expect(sessionDb.delete).not.toHaveBeenCalled();
    });

    it("deletes an unattended session, audits, and recomputes dates", async () => {
      sessionDb.findUnique.mockResolvedValue({ offeringId: "o1", _count: { attendances: 0 }, assignments: [] });
      expect(await del()).toEqual({ ok: true });
      expect(sessionDb.delete).toHaveBeenCalledWith({ where: { id: "s1" } });
      expect(emit).toHaveBeenCalledExactlyOnceWith(p, {
        type: "education.session.deleted",
        entityId: "s1",
        actor: actor("U-Ada"),
        data: { offeringId: "o1" },
        request: undefined,
      });
      expect(offeringDb.update).toHaveBeenCalledWith({
        where: { id: "o1" },
        data: { startsAt: null, endsAt: null },
      });
      expect(p.educationInviteCancellation.createMany).not.toHaveBeenCalled();
    });

    it("refuses once a student has submitted work for one of its assignments", async () => {
      sessionDb.findUnique.mockResolvedValue({
        offeringId: "o1",
        _count: { attendances: 0 },
        assignments: [{ id: "a1", _count: { submissions: 0 } }, { id: "a2", _count: { submissions: 1 } }],
      });
      expect(await del()).toMatchObject({ status: 400, error: expect.stringContaining("already submitted work") });
      expect(p.educationAssignment.delete).not.toHaveBeenCalled();
      expect(sessionDb.delete).not.toHaveBeenCalled();
    });

    it("queues the session's calendar invite for cancellation", async () => {
      sessionDb.findUnique.mockResolvedValue({ offeringId: "o1", inviteEventId: "ev1", _count: { attendances: 0 }, assignments: [] });
      expect(await del()).toEqual({ ok: true });
      expect(p.educationInviteCancellation.createMany).toHaveBeenCalledWith({
        data: [{ eventId: "ev1" }],
        skipDuplicates: true,
      });
      expect(sessionDb.delete).toHaveBeenCalledWith({ where: { id: "s1" } });
    });
  });
});

describe("set-instructors / invite validation not covered elsewhere", () => {
  beforeEach(() => {
    offeringDb.findUnique.mockResolvedValue({ id: "o1", type: "Workshop", status: "Draft", title: "T", sessions: [] });
  });

  it("set-instructors fails when no term covers the offering's dates", async () => {
    offeringDb.findUnique.mockResolvedValue({ id: "o1", type: "Workshop", status: "Draft", title: "T", sessions: [], startsAt: null, registrationOpensAt: new Date("2099-01-01T00:00:00Z") });
    p.term.findFirst.mockResolvedValue(null);
    expect(await runOfferingAction(fd({ intent: "set-instructors", offeringId: "o1", userIds: "u1" }), "U")).toEqual({
      error: "No term covers this offering's dates",
      status: 500,
    });
    expect(p.instructorAssignment.deleteMany).not.toHaveBeenCalled();
  });

  it("remove-external-instructor requires a userId", async () => {
    expect(await runOfferingAction(fd({ intent: "remove-external-instructor", offeringId: "o1" }), "U")).toEqual({
      error: "userId is required",
      status: 400,
    });
  });
});

describe("reads", () => {
  const instr = (id: string, photo: string | null) => ({
    userId: id,
    user: { firstName: "Grace", lastName: "Hopper", photoUrl: photo },
  });
  const offeringRow = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    type: "Miniseries",
    title: `T-${id}`,
    iconEmoji: null,
    coverUrl: null,
    photoKeys: [],
    status: "Published",
    capacity: 10,
    requiresReview: true,
    registrationOpensAt: new Date(),
    registrationClosesAt: new Date(),
    startsAt: null,
    endsAt: null,
    closedOutAt: null,
    instructors: [instr("i1", "k1")],
    sessions: [{ id: "s", datetime: new Date() }],
    ...over,
  });

  describe("listCatalog", () => {
    it("shapes offerings with approved counts and resolved instructor photos, for an anonymous caller", async () => {
      offeringDb.findMany.mockResolvedValue([offeringRow("o1"), offeringRow("o2")]);
      appDb.groupBy.mockResolvedValue([{ offeringId: "o1", _count: { _all: 4 } }]);
      const out = await listCatalog();
      expect(offeringDb.findMany.mock.calls[0][0].where).toEqual({ status: "Published" });
      expect(out.map((o) => [o.id, o.approvedCount, o.myStatus, o.openAssignments, o.sessionCount])).toEqual([
        ["o1", 4, null, 0, 1],
        ["o2", 0, null, 0, 1],
      ]);
      expect(out[0].instructors[0]).toEqual({ userId: "i1", name: "Grace Hopper", photoUrl: "resolved:k1" });
      expect(out[0].instructorNames).toEqual(["Grace Hopper"]);
      expect(appDb.findMany).not.toHaveBeenCalled();
    });

    it("adds archived offerings when asked, for the member catalog's Past section", async () => {
      offeringDb.findMany.mockResolvedValue([]);
      appDb.groupBy.mockResolvedValue([]);
      await listCatalog(undefined, { includeArchived: true });
      expect(offeringDb.findMany.mock.calls[0][0].where).toEqual({
        status: { in: ["Published", "Archived"] },
      });
    });

    it("returns a viewable cover and each distinct session location", async () => {
      offeringDb.findMany.mockResolvedValue([
        offeringRow("o1", {
          coverUrl: "uploads/offering-covers/c.png",
          sessions: [
            { id: "s1", datetime: new Date(), location: " DALI Lab " },
            { id: "s2", datetime: new Date(), location: "DALI Lab" },
            { id: "s3", datetime: new Date(), location: null },
          ],
        }),
        offeringRow("o2", { coverUrl: "pattern:dots" }),
      ]);
      appDb.groupBy.mockResolvedValue([]);
      const out = await listCatalog();
      expect(out[0]).toMatchObject({ coverSrc: "resolved:uploads/offering-covers/c.png", locations: ["DALI Lab"] });
      expect(out[1]).toMatchObject({ coverSrc: "pattern:dots", locations: [] });
    });

    it("counts only unsubmitted, not-yet-due assignments for offerings the user is Approved in", async () => {
      const future = new Date(Date.now() + 86_400_000);
      const past = new Date(Date.now() - 86_400_000);
      offeringDb.findMany.mockResolvedValue([offeringRow("o1"), offeringRow("o2")]);
      appDb.groupBy.mockResolvedValue([]);
      appDb.findMany.mockResolvedValue([
        { offeringId: "o1", status: "Approved" },
        { offeringId: "o2", status: "Waitlisted" },
      ]);
      p.educationAssignment.findMany.mockResolvedValue([
        { id: "a-open", dueAt: future, offeringId: "o1", session: null },
        { id: "a-nodue", dueAt: null, offeringId: null, session: { offeringId: "o1" } },
        { id: "a-past", dueAt: past, offeringId: "o1", session: null },
        { id: "a-done", dueAt: future, offeringId: "o1", session: null },
        { id: "a-orphan", dueAt: future, offeringId: null, session: null },
      ]);
      p.educationSubmission.findMany.mockResolvedValue([{ assignmentId: "a-done" }]);
      const out = await listCatalog("U-Ada");
      expect(out.find((o) => o.id === "o1")).toMatchObject({ myStatus: "Approved", openAssignments: 2 });
      expect(out.find((o) => o.id === "o2")).toMatchObject({ myStatus: "Waitlisted", openAssignments: 0 });
      expect(p.educationAssignment.findMany.mock.calls[0][0].where.OR[0]).toEqual({
        offeringId: { in: ["o1"] },
      });
      expect(p.educationSubmission.findMany.mock.calls[0][0].where.submittedAt).toEqual({ not: null });
    });
  });

  describe("listMyApplications", () => {
    it("flattens each application with its offering and certificate id", async () => {
      const submittedAt = new Date("2026-09-01T00:00:00Z");
      appDb.findMany.mockResolvedValue([
        {
          id: "a1",
          status: "Approved",
          submittedAt,
          offering: { id: "o1", title: "T", type: "Workshop", endsAt: null, closedOutAt: null },
          certificate: { id: "c1" },
        },
        {
          id: "a2",
          status: "Rejected",
          submittedAt,
          offering: { id: "o2", title: "U", type: "Miniseries", endsAt: null, closedOutAt: null },
          certificate: null,
        },
      ]);
      const out = await listMyApplications("U-Ada");
      expect(appDb.findMany.mock.calls[0][0].where).toEqual({ applicantUserId: "U-Ada" });
      expect(out.map((a) => [a.id, a.offeringId, a.certificateId])).toEqual([
        ["a1", "o1", "c1"],
        ["a2", "o2", null],
      ]);
    });
  });

  describe("term tags", () => {
    const at = (iso: string) => new Date(iso);

    it("tags each offering with the term its first session falls in, or the next one after a break", async () => {
      offeringDb.findMany.mockResolvedValue([
        offeringRow("fall", { startsAt: at("2025-10-01T18:00:00Z") }),
        offeringRow("winter", { startsAt: at("2026-02-01T18:00:00Z") }),
        offeringRow("break", { startsAt: at("2025-12-20T18:00:00Z") }),
        offeringRow("later", { startsAt: at("2026-05-01T18:00:00Z") }),
      ]);
      appDb.groupBy.mockResolvedValue([]);
      const out = await listCatalog();
      expect(out.map((o) => [o.id, o.termCode])).toEqual([
        ["fall", "25F"],
        ["winter", "26W"],
        ["break", "26W"],
        ["later", null],
      ]);
    });

    it("falls back to when registration opens for an offering without sessions", async () => {
      offeringDb.findMany.mockResolvedValue([
        offeringRow("draft", { startsAt: null, registrationOpensAt: at("2026-01-10T00:00:00Z"), sessions: [] }),
      ]);
      appDb.groupBy.mockResolvedValue([]);
      vi.mocked(manageableOfferingIds).mockResolvedValue("all");
      expect((await listManageable("U"))[0].termCode).toBe("26W");
    });
  });

  describe("listManageable", () => {
    it("returns nothing for an instructor with no offerings, without querying", async () => {
      vi.mocked(manageableOfferingIds).mockResolvedValue([]);
      expect(await listManageable("U")).toEqual([]);
      expect(offeringDb.findMany).not.toHaveBeenCalled();
    });

    it("Core sees all statuses; an instructor is scoped to their ids; pending counts only Submitted", async () => {
      offeringDb.findMany.mockResolvedValue([offeringRow("o1", { status: "Draft" })]);
      appDb.groupBy.mockImplementation(async (q: any) =>
        q.where.status === "Submitted"
          ? [{ offeringId: "o1", _count: { _all: 3 } }]
          : [{ offeringId: "o1", _count: { _all: 5 } }],
      );
      vi.mocked(manageableOfferingIds).mockResolvedValue("all");
      const out = await listManageable("U");
      expect(offeringDb.findMany.mock.calls[0][0].where).toEqual({});
      expect(out[0]).toMatchObject({ approvedCount: 5, pendingCount: 3 });

      vi.mocked(manageableOfferingIds).mockResolvedValue(["o1"]);
      await listManageable("U");
      expect(offeringDb.findMany.mock.calls[1][0].where).toEqual({ id: { in: ["o1"] } });
    });
  });

  describe("getOfferingDetail", () => {
    it("returns null for an unknown offering", async () => {
      offeringDb.findUnique.mockResolvedValue(null);
      expect(await getOfferingDetail("x")).toBeNull();
    });

    it("adds the approved count and named instructors with resolved photos", async () => {
      offeringDb.findUnique.mockResolvedValue({ ...offeringRow("o1"), sessions: [] });
      appDb.groupBy.mockResolvedValue([{ offeringId: "o1", _count: { _all: 7 } }]);
      const out = await getOfferingDetail("o1");
      expect(out?.approvedCount).toBe(7);
      expect(out?.instructors).toEqual([{ userId: "i1", name: "Grace Hopper", photoUrl: "resolved:k1" }]);
    });
  });

  describe("getHomeEducationSummary", () => {
    it("counts enrolled, pending (Submitted + Waitlisted) and open offerings; skips assignment queries when not enrolled", async () => {
      appDb.findMany.mockResolvedValue([
        { offeringId: "o1", status: "Submitted" },
        { offeringId: "o2", status: "Waitlisted" },
        { offeringId: "o3", status: "Rejected" },
      ]);
      offeringDb.count.mockResolvedValue(6);
      expect(await getHomeEducationSummary("U")).toEqual({
        enrolledCount: 0,
        openOfferings: 6,
        pendingCount: 2,
        openAssignments: 0,
      });
      expect(p.educationAssignment.findMany).not.toHaveBeenCalled();
      expect(appDb.findMany.mock.calls[0][0].where).toEqual({
        applicantUserId: "U",
        offering: { status: "Published" },
      });
    });

    it("subtracts submitted work from future-due assignments in enrolled offerings", async () => {
      appDb.findMany.mockResolvedValue([
        { offeringId: "o1", status: "Approved" },
        { offeringId: "o2", status: "Approved" },
      ]);
      offeringDb.count.mockResolvedValue(0);
      p.educationAssignment.findMany.mockResolvedValue([{ id: "a1" }, { id: "a2" }, { id: "a3" }]);
      p.educationSubmission.findMany.mockResolvedValue([{ assignmentId: "a2" }]);
      const out = await getHomeEducationSummary("U");
      expect(out.enrolledCount).toBe(2);
      expect(out.openAssignments).toBe(2);
      expect(p.educationAssignment.findMany.mock.calls[0][0].where.dueAt).toHaveProperty("gt");
      expect(p.educationSubmission.findMany.mock.calls[0][0].where.submittedAt).toEqual({ not: null });
    });
  });
});
