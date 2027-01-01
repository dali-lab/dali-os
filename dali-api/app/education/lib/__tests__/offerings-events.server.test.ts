import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), currentTerm: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/promotion-notify.server", () => ({ notifyAdminsOfPromotion: vi.fn() }));
vi.mock("~/lib/dartmouth-people", () => ({ peopleByNetId: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({
  isOfferingManager: vi.fn(),
  manageableOfferingIds: vi.fn(),
}));
vi.mock("~/education/lib/notifications.server", () => ({ notifyExternalInstructorInvite: vi.fn() }));
vi.mock("~/education/lib/application-form.server", () => ({ createOfferingApplicationForm: vi.fn() }));
vi.mock("~/education/lib/ems-booking.server", async (orig) => ({
  ...(await orig<typeof import("~/education/lib/ems-booking.server")>()),
  replaceEmsBookingsWithTypedRoom: vi.fn(),
}));
vi.mock("~/education/lib/session-invite-sync.server", () => ({ invitesGoOut: vi.fn(), syncSessionInvites: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore, currentTerm } from "~/lib/roles";
import { emit } from "~/lib/events/emit.server";
import { notifyAdminsOfPromotion } from "~/lib/promotion-notify.server";
import { peopleByNetId } from "~/lib/dartmouth-people";
import { isOfferingManager } from "~/education/lib/access.server";
import { notifyExternalInstructorInvite } from "~/education/lib/notifications.server";
import { createOfferingApplicationForm } from "~/education/lib/application-form.server";
import { invitesGoOut, syncSessionInvites } from "~/education/lib/session-invite-sync.server";
import { replaceEmsBookingsWithTypedRoom } from "~/education/lib/ems-booking.server";
import { runOfferingAction } from "~/education/lib/offerings.server";

const m = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>> & {
  $transaction: ReturnType<typeof vi.fn>;
};
const actor = { kind: "member", userId: "core-1" };
const request = new Request("http://x");

function fd(entries: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}
const run = (entries: Record<string, string | string[]>) =>
  runOfferingAction(fd({ offeringId: "off-1", ...entries }), "core-1", request);

beforeEach(() => {
  vi.resetAllMocks();
  m.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(emit).mockResolvedValue(undefined);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isOfferingManager).mockResolvedValue(true);
  vi.mocked(currentTerm).mockResolvedValue({ id: "term-1" } as never);
  m.term.findFirst.mockResolvedValue({ id: "term-1" });
  vi.mocked(notifyAdminsOfPromotion).mockResolvedValue(undefined as never);
  vi.mocked(notifyExternalInstructorInvite).mockResolvedValue(undefined);
  m.educationOffering.findUnique.mockResolvedValue({ id: "off-1", title: "Git", type: "Workshop", status: "Draft", sessions: [], startsAt: null, registrationOpensAt: new Date("2026-09-01T00:00:00Z") });
  m.educationSession.findMany.mockResolvedValue([]);
  m.educationOffering.update.mockResolvedValue({});
  vi.mocked(replaceEmsBookingsWithTypedRoom).mockResolvedValue([]);
});

describe("create-offering", () => {
  const valid = {
    intent: "create-offering",
    type: "Workshop",
    title: " Git ",
    capacity: "10",
    registrationOpensAt: "2026-09-01T09:00",
    registrationClosesAt: "2026-09-10T09:00",
  };

  it("creates the offering and its description room in one transaction, then builds the form after commit", async () => {
    m.educationOffering.create.mockResolvedValue({ id: "off-9" });
    const order: string[] = [];
    m.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const out = await fn(prisma);
      order.push("commit");
      return out;
    });
    vi.mocked(createOfferingApplicationForm).mockImplementation((async () => {
      order.push("form");
    }) as never);
    await run(valid);
    expect(order).toEqual(["commit", "form"]);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({
      type: "education.offering.created",
      entityId: "off-9",
      data: { type: "Workshop", clonedFromId: null },
    }));
  });

  it("emits nothing and builds no form when the insert throws", async () => {
    m.educationOffering.create.mockRejectedValueOnce(new Error("db"));
    await expect(run(valid)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
    expect(createOfferingApplicationForm).not.toHaveBeenCalled();
  });
});

describe("duplicate-offering", () => {
  it("emits offering.created pointing at the source and copying instructors in the same transaction", async () => {
    m.educationOffering.findUnique
      .mockResolvedValueOnce({ id: "off-1", title: "Git", type: "Workshop", status: "Draft", sessions: [] })
      .mockResolvedValueOnce({
        type: "Workshop", title: "Git", capacity: 5, requiresReview: false, calendarEmail: null,
        completionThreshold: 0.8, completionMinSessions: null,
        registrationOpensAt: new Date("2026-09-01"), registrationClosesAt: new Date("2026-09-10"),
        sessions: [], instructors: [{ userId: "i1" }],
      });
    m.educationOffering.create.mockResolvedValue({ id: "off-2" });
    await run({ intent: "duplicate-offering" });
    expect(m.instructorAssignment.createMany).toHaveBeenCalledWith({
      data: [{ userId: "i1", offeringId: "off-2", termId: "term-1" }],
      skipDuplicates: true,
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.offering.created",
      entityId: "off-2",
      actor,
      data: { type: "Workshop", clonedFromId: "off-1" },
      request,
      auditMetadata: { title: "Git (copy)" },
    });
  });
});

describe("update-session", () => {
  it("emits session.updated with the written fields and recomputes dates in the same transaction", async () => {
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1" });
    await run({ intent: "update-session", sessionId: "s1", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T11:00", title: "Intro" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.session.updated",
      entityId: "s1",
      actor,
      data: { offeringId: "off-1", fields: ["title", "datetime", "endsAt", "location", "notes", "recordingUrl"] },
      request,
    });
    expect(m.educationOffering.update).toHaveBeenCalled();
  });

  it("replaces the EMS booking when the room changes, before saving it", async () => {
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1", location: "ECSC B12" });
    vi.mocked(replaceEmsBookingsWithTypedRoom).mockResolvedValue([620264]);
    const out = await run({ intent: "update-session", sessionId: "s1", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T11:00", location: " Makerspace " });
    expect(out).toEqual({ ok: true, id: "s1", removedReservations: [620264] });
    expect(replaceEmsBookingsWithTypedRoom).toHaveBeenCalledWith(prisma, "off-1", ["s1"], "Makerspace");
    expect(m.educationSession.update.mock.calls[0][0].data.location).toBe("Makerspace");
  });

  it("leaves the EMS booking alone when the room didn't change", async () => {
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1", location: "ECSC B12" });
    const out = await run({ intent: "update-session", sessionId: "s1", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T11:00", location: "ECSC B12", title: "New name" });
    expect(out).toEqual({ ok: true, id: "s1", removedReservations: [] });
    expect(replaceEmsBookingsWithTypedRoom).not.toHaveBeenCalled();
  });

  it("emits nothing when the update throws", async () => {
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1" });
    m.educationSession.update.mockRejectedValueOnce(new Error("db"));
    await expect(run({ intent: "update-session", sessionId: "s1", datetime: "2026-09-01T10:00", endsAt: "2026-09-01T11:00" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("set-sessions-location", () => {
  it("sets one location on every picked session and emits session.updated for each", async () => {
    m.educationSession.findMany.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);
    const out = await run({ intent: "set-sessions-location", sessionId: ["s1", "s2", "s1"], location: "  Makerspace " });
    expect(out).toEqual({ ok: true, count: 2, removedReservations: [] });
    expect(replaceEmsBookingsWithTypedRoom).toHaveBeenCalledWith(prisma, "off-1", ["s1", "s2"], "Makerspace");
    expect(m.educationSession.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["s1", "s2"] }, offeringId: "off-1" },
      select: { id: true },
    });
    expect(m.educationSession.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["s1", "s2"] } },
      data: { location: "Makerspace" },
    });
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith(prisma, {
      type: "education.session.updated",
      entityId: "s2",
      actor,
      data: { offeringId: "off-1", fields: ["location"] },
      request,
    });
  });

  it("replaces EMS bookings on the picked sessions and says which reservations to cancel", async () => {
    m.educationSession.findMany.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);
    vi.mocked(replaceEmsBookingsWithTypedRoom).mockResolvedValue([620264]);
    const out = await run({ intent: "set-sessions-location", sessionId: ["s1", "s2"], location: "Makerspace" });
    expect(out).toEqual({ ok: true, count: 2, removedReservations: [620264] });
  });

  it("clears the location when it's left empty", async () => {
    m.educationSession.findMany.mockResolvedValue([{ id: "s1" }]);
    await run({ intent: "set-sessions-location", sessionId: "s1", location: "   " });
    expect(m.educationSession.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["s1"] } }, data: { location: null } });
  });

  it("refuses a session from another course and writes nothing", async () => {
    m.educationSession.findMany.mockResolvedValue([{ id: "s1" }]);
    const out = await run({ intent: "set-sessions-location", sessionId: ["s1", "other"], location: "Makerspace" });
    expect(out).toEqual({ error: "Session not found", status: 404 });
    expect(m.educationSession.updateMany).not.toHaveBeenCalled();
    expect(replaceEmsBookingsWithTypedRoom).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("asks for at least one session", async () => {
    const out = await run({ intent: "set-sessions-location", location: "Makerspace" });
    expect(out).toEqual({ error: "Pick at least one session", status: 400 });
    expect(m.educationSession.updateMany).not.toHaveBeenCalled();
  });

  it("refuses someone who can't manage the course", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    m.educationSession.findMany.mockResolvedValue([{ id: "s1" }]);
    const out = await run({ intent: "set-sessions-location", sessionId: "s1", location: "Makerspace" });
    expect(out).toMatchObject({ status: 403 });
    expect(m.educationSession.updateMany).not.toHaveBeenCalled();
  });
});

describe("set-instructors", () => {
  it("emits instructors.changed and tells admins about new instructors only after the transaction commits", async () => {
    m.instructorAssignment.findMany.mockResolvedValue([{ userId: "old" }]);
    let committed = false;
    m.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const out = await fn(prisma);
      expect(notifyAdminsOfPromotion).not.toHaveBeenCalled();
      committed = true;
      return out;
    });
    await run({ intent: "set-instructors", userIds: ["old", "new"] });
    expect(committed).toBe(true);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.instructors.changed",
      entityId: "off-1",
      actor,
      data: { userIds: ["old", "new"] },
      request,
    });
    expect(notifyAdminsOfPromotion).toHaveBeenCalledTimes(1);
    expect(notifyAdminsOfPromotion).toHaveBeenCalledWith(expect.objectContaining({ userId: "new" }));
  });

  it("files instructors under the term the offering ran in, not the current term", async () => {
    const ranAt = new Date("2025-09-22T21:30:00Z");
    vi.mocked(currentTerm).mockResolvedValue({ id: "term-27W" } as never);
    m.educationOffering.findUnique.mockResolvedValue({ id: "off-1", title: "Git", type: "Workshop", status: "Archived", sessions: [], startsAt: ranAt, registrationOpensAt: new Date("2025-09-08T00:00:00Z") });
    m.term.findFirst.mockImplementation(async (args: { where: { startDate?: { lte?: Date } } }) =>
      args.where.startDate?.lte?.getTime() === ranAt.getTime() ? { id: "term-25F" } : null,
    );
    m.instructorAssignment.findMany.mockResolvedValue([]);
    await run({ intent: "set-instructors", userIds: ["new"] });
    expect(m.instructorAssignment.createMany).toHaveBeenCalledWith({
      data: [{ userId: "new", offeringId: "off-1", termId: "term-25F" }],
      skipDuplicates: true,
    });
  });

  it("emits and notifies nothing when the write throws", async () => {
    m.instructorAssignment.findMany.mockResolvedValue([]);
    m.instructorAssignment.createMany.mockRejectedValueOnce(new Error("db"));
    await expect(run({ intent: "set-instructors", userIds: ["new"] })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
    expect(notifyAdminsOfPromotion).not.toHaveBeenCalled();
  });
});

describe("invite-external-instructor", () => {
  const invite = { intent: "invite-external-instructor", netId: "F00ABC", firstName: "Ada", lastName: "Lovelace" };
  const person = { dartmouthAffiliation: "DART", isAlum: false, isStudent: true, classYear: 2027, departmentClass: "'27", email: null, name: null };
  const user = { id: "u1", firstName: "Ada", dartmouthEmail: "f00abc@dartmouth.edu", netId: "f00abc" };

  it("emits instructors.invited with the NetID kept to audit metadata, and emails after", async () => {
    vi.mocked(peopleByNetId).mockResolvedValue(person as never);
    m.user.upsert.mockResolvedValue(user);
    m.instructorAssignment.findFirst.mockResolvedValue(null);
    await run(invite);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.instructors.invited",
      entityId: "off-1",
      actor,
      data: { userId: "u1" },
      request,
      auditMetadata: { netId: "f00abc" },
    });
    expect(notifyExternalInstructorInvite).toHaveBeenCalled();
  });

  it("emits and emails nothing when already assigned", async () => {
    vi.mocked(peopleByNetId).mockResolvedValue(person as never);
    m.user.upsert.mockResolvedValue(user);
    m.instructorAssignment.findFirst.mockResolvedValue({ id: "ia" });
    await run(invite);
    expect(emit).not.toHaveBeenCalled();
    expect(notifyExternalInstructorInvite).not.toHaveBeenCalled();
  });
});

describe("remove-external-instructor", () => {
  it("emits external_removed only when an assignment was removed", async () => {
    m.instructorAssignment.deleteMany.mockResolvedValue({ count: 1 });
    await run({ intent: "remove-external-instructor", userId: "ext-1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.instructors.external_removed",
      entityId: "off-1",
      actor,
      data: { userId: "ext-1" },
      request,
    });
    vi.mocked(emit).mockClear();
    m.instructorAssignment.deleteMany.mockResolvedValue({ count: 0 });
    await run({ intent: "remove-external-instructor", userId: "ext-1" });
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("send-session-invites", () => {
  beforeEach(() => {
    vi.mocked(invitesGoOut).mockReturnValue(true);
    vi.mocked(syncSessionInvites).mockReset();
  });

  it("syncs only this course's invites and reports how many sessions changed", async () => {
    vi.mocked(syncSessionInvites).mockResolvedValue({ items: 3, failed: 0, errors: [] });
    const out = await run({ intent: "send-session-invites" });
    expect(out).toEqual({ ok: true, count: 3 });
    expect(syncSessionInvites).toHaveBeenCalledWith({ now: expect.any(Date), offeringId: "off-1" });
  });

  it("refuses outside prod without calling Google", async () => {
    vi.mocked(invitesGoOut).mockReturnValue(false);
    const out = await run({ intent: "send-session-invites" });
    expect(out).toEqual({ error: "Calendar invites only go out from the live DALI OS", status: 409 });
    expect(syncSessionInvites).not.toHaveBeenCalled();
  });

  it("passes on a missing Education sender", async () => {
    vi.mocked(syncSessionInvites).mockRejectedValue(new Error("No Education sender with calendar access"));
    const out = await run({ intent: "send-session-invites" });
    expect(out).toEqual({ error: "No Education sender with calendar access", status: 502 });
  });

  it("says so when some invites fail", async () => {
    vi.mocked(syncSessionInvites).mockResolvedValue({ items: 1, failed: 1, errors: ["session s2: boom"] });
    const out = await run({ intent: "send-session-invites" });
    expect(out).toEqual({ error: "Some invites didn't send. Try again in a minute.", status: 502 });
  });

  it("refuses someone who can't manage the course", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    const out = await run({ intent: "send-session-invites" });
    expect(out).toMatchObject({ status: 403 });
    expect(syncSessionInvites).not.toHaveBeenCalled();
  });
});
