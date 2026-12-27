import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => true,
  getDownloadUrl: vi.fn(async (key: string) => `https://signed.example/${key}`),
}));
vi.mock("~/lib/roles", () => ({
  currentTerm: vi.fn(),
  currentTermMemberWhere: vi.fn(),
  getUserRoles: vi.fn(),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));

import { currentTerm, currentTermMemberWhere } from "~/lib/roles";
import { notify } from "~/lib/notify.server";
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  syncCreditForAttendance,
  grantTeachingCredits,
  termForDate,
  revokeManualCredit,
  grantManualCredit,
  complianceForTerm,
  myCeStatus,
  submitReflection,
  remindNonCompliant,
  saveCeEdit,
  ceOfferingsForTerm,
} from "~/education/lib/ce-credits.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;

// The lib takes a TransactionClient; the mock client doubles as one.
const tx = prisma as never;
const actor = { kind: "member", userId: "ins-1" };
const base = { userId: "user-1", sessionId: "sess-1", sessionDate: new Date("2026-07-01"), actorId: "ins-1" };

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.cECredit.findMany.mockResolvedValue([]);
  mockPrisma.cEReflection.findMany.mockResolvedValue([]);
  mockPrisma.cETermOverride.findMany.mockResolvedValue([]);
  mockPrisma.educationSession.findMany.mockResolvedValue([]);
  (prisma as unknown as { $transaction: unknown }).$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(prisma));
});

describe("syncCreditForAttendance", () => {
  it("grants a credit on Present and emits cecredit.earned", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue(null);
    mockPrisma.term.findFirst.mockResolvedValue({ id: "term-26X" });
    mockPrisma.cECredit.create.mockResolvedValue({ id: "c1" });
    const request = new Request("http://x");

    await syncCreditForAttendance(tx, { ...base, status: "Present", request });

    expect(mockPrisma.cECredit.create).toHaveBeenCalledWith({
      data: { userId: "user-1", termId: "term-26X", sessionId: "sess-1" },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.cecredit.earned",
      entityId: "c1",
      actor,
      data: { userId: "user-1", termId: "term-26X", source: "attendance", sessionId: "sess-1" },
      request,
    });
  });

  it("is idempotent: an existing credit is left alone and nothing is emitted", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue({ id: "c1" });
    await syncCreditForAttendance(tx, { ...base, status: "Present" });
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("revokes the derived row when the mark moves off Present and emits cecredit.lapsed", async () => {
    mockPrisma.cECredit.findMany.mockResolvedValue([{ id: "c1" }]);
    await syncCreditForAttendance(tx, { ...base, status: "Excused" });

    expect(mockPrisma.cECredit.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["c1"] } } });
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.cecredit.lapsed",
      entityId: "c1",
      actor,
      data: { userId: "user-1", sessionId: "sess-1" },
      request: undefined,
    });
  });

  it("emits nothing when un-marking a student who had no credit", async () => {
    mockPrisma.cECredit.findMany.mockResolvedValue([]);
    await syncCreditForAttendance(tx, { ...base, status: null });
    expect(mockPrisma.cECredit.deleteMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("no-ops the grant when no term exists", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue(null);
    mockPrisma.term.findFirst.mockResolvedValue(null);

    await syncCreditForAttendance(tx, { ...base, status: "Present" });

    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("grantTeachingCredits", () => {
  it("creates a credit per instructor and emits cecredit.earned for each", async () => {
    mockPrisma.cECredit.create.mockResolvedValueOnce({ id: "c1" }).mockResolvedValueOnce({ id: "c2" });
    await grantTeachingCredits(tx, {
      userIds: ["i1", "i2"], termId: "t1", offeringId: "o1", offeringTitle: "Git", actorId: "ins-1",
    });
    expect(mockPrisma.cECredit.create.mock.calls[0][0].data).toEqual({
      userId: "i1", termId: "t1", grantedById: "ins-1", reason: "Taught Git",
    });
    expect(vi.mocked(emit).mock.calls.map((c) => [c[1].entityId, (c[1].data as { source: string }).source])).toEqual([
      ["c1", "teaching"],
      ["c2", "teaching"],
    ]);
  });
});

describe("termForDate", () => {
  it("rolls forward to the next term for inter-term-gap dates", async () => {
    // No containing term, then an upcoming one.
    mockPrisma.term.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "term-26F" });

    const term = await termForDate(tx, new Date("2026-08-30"));

    expect(term).toEqual({ id: "term-26F" });
    const secondCall = mockPrisma.term.findFirst.mock.calls[1][0];
    expect(secondCall.where.startDate.gt).toBeInstanceOf(Date);
    expect(secondCall.orderBy).toEqual({ sortKey: "asc" });
  });
});

describe("manual grants", () => {
  const grant = { userId: "user-1", termId: "term-1", reason: " Async check-in ", actorId: "core-1" };

  it("requires a reason", async () => {
    const res = await grantManualCredit({ ...grant, reason: "  " });
    expect(res).toMatchObject({ status: 400 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("404s for an unknown member or term", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-1" });
    expect(await grantManualCredit(grant)).toMatchObject({ status: 404 });
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
  });

  it("creates the credit and emits cecredit.granted with the reason kept to audit metadata", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-1" });
    mockPrisma.cECredit.create.mockResolvedValue({ id: "c9" });
    const request = new Request("http://x");
    expect(await grantManualCredit({ ...grant, request })).toEqual({ ok: true });
    expect(mockPrisma.cECredit.create.mock.calls[0][0].data).toEqual({
      userId: "user-1", termId: "term-1", grantedById: "core-1", reason: "Async check-in",
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.cecredit.granted",
      entityId: "c9",
      actor: { kind: "member", userId: "core-1" },
      data: { userId: "user-1", termId: "term-1" },
      auditTargetId: "user-1",
      request,
      auditMetadata: { reason: "Async check-in" },
    });
  });

  it("emits nothing when the insert throws", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: "user-1" });
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-1" });
    mockPrisma.cECredit.create.mockRejectedValueOnce(new Error("db"));
    await expect(grantManualCredit(grant)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("refuses to revoke attendance-derived rows", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue({
      id: "credit-1",
      sessionId: "sess-1",
      userId: "user-1",
    });

    const res = await revokeManualCredit({ creditId: "credit-1", actorId: "core-1" });

    expect(res).toMatchObject({ status: 400 });
    expect(mockPrisma.cECredit.delete).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("revokes manual rows and emits cecredit.revoked", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue({
      id: "credit-1",
      sessionId: null,
      userId: "user-1",
    });

    const res = await revokeManualCredit({ creditId: "credit-1", actorId: "core-1" });

    expect(res).toEqual({ ok: true });
    expect(mockPrisma.cECredit.delete).toHaveBeenCalledWith({
      where: { id: "credit-1" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.cecredit.revoked",
      entityId: "credit-1",
      actor: { kind: "member", userId: "core-1" },
      data: { userId: "user-1" },
      auditTargetId: "user-1",
      request: undefined,
    });
  });

  it("emits nothing when the revoke throws", async () => {
    mockPrisma.cECredit.findUnique.mockResolvedValue({ id: "credit-1", sessionId: null, userId: "user-1" });
    mockPrisma.cECredit.delete.mockRejectedValueOnce(new Error("db"));
    await expect(revokeManualCredit({ creditId: "credit-1", actorId: "core-1" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

const users = [
  { id: "u-none", firstName: "Ann", lastName: "None", photoUrl: null },
  { id: "u-attend", firstName: "Ben", lastName: "Attend", photoUrl: null },
  { id: "u-done", firstName: "Cat", lastName: "Done", photoUrl: null },
  { id: "u-fellow", firstName: "Dan", lastName: "Fellow", photoUrl: null },
  { id: "u-grant", firstName: "Eve", lastName: "Grant", photoUrl: null },
  { id: "u-forced", firstName: "Fay", lastName: "Forced", photoUrl: null },
  { id: "u-blocked", firstName: "Gus", lastName: "Blocked", photoUrl: null },
];

const sessionCredit = (
  userId: string,
  sessionId: string,
  type: string,
  title = "Portfolio",
  grantedById: string | null = null,
) => ({
  id: `c-${userId}-${sessionId}`,
  userId,
  reason: null,
  sessionId,
  grantedById,
  session: { datetime: new Date("2026-11-04"), sequence: 2, offeringId: `o-${sessionId}`, offering: { title, type } },
  grantedBy: null,
});

const grantCredit = (userId: string, reason = "Async CEC check-in") => ({
  id: `g-${userId}`,
  userId,
  reason,
  sessionId: null,
  grantedById: "core-1",
  session: null,
  grantedBy: { firstName: "Core", lastName: "Lead" },
});

const reflection = (userId: string, sessionId: string | null) => ({
  id: `r-${userId}`,
  userId,
  sessionId,
  body: "Learned a lot",
  createdAt: new Date(),
  updatedAt: new Date(),
});

function seedTerm() {
  mockPrisma.user.findMany.mockResolvedValue(users);
  mockPrisma.cECredit.findMany.mockResolvedValue([
    sessionCredit("u-attend", "s1", "Workshop"),
    sessionCredit("u-done", "s2", "Miniseries", "Product Design"),
    sessionCredit("u-fellow", "s3", "Fellowship"),
    grantCredit("u-grant"),
    sessionCredit("u-blocked", "s1", "Workshop"),
  ]);
  mockPrisma.cEReflection.findMany.mockResolvedValue([
    reflection("u-done", "s2"),
    reflection("u-blocked", "s1"),
  ]);
  mockPrisma.cETermOverride.findMany.mockResolvedValue([
    { userId: "u-forced", completion: "Complete", note: "Ran a session" },
    { userId: "u-blocked", completion: "NotComplete", note: "Reflection was blank" },
  ]);
}

const stateOf = (rows: { userId: string; state: string }[]) =>
  Object.fromEntries(rows.map((r) => [r.userId, r.state]));

describe("complianceForTerm", () => {
  beforeEach(() => {
    vi.mocked(currentTerm).mockResolvedValue({ id: "term-26F" } as never);
    vi.mocked(currentTermMemberWhere).mockResolvedValue({ membershipStatus: "Active" } as never);
    seedTerm();
  });

  it("works out each member's state from credits, reflections and Core's call", async () => {
    const rows = await complianceForTerm("term-26F");
    expect(stateOf(rows)).toEqual({
      "u-none": "credit_due",
      "u-attend": "reflection_due",
      "u-done": "auto",
      "u-fellow": "credit_due",
      "u-grant": "reflection_due",
      "u-forced": "override",
      "u-blocked": "marked_incomplete",
    });
  });

  it("returns the credit source, reflection and note for each row", async () => {
    const rows = await complianceForTerm("term-26F");
    const byId = Object.fromEntries(rows.map((r) => [r.userId, r]));
    expect(byId["u-done"]).toMatchObject({
      compliant: true,
      earnedFrom: "o-s2",
      reflection: { sessionId: "s2", body: "Learned a lot" },
      attended: [
        { sessionId: "s2", offeringId: "o-s2", offeringTitle: "Product Design", offeringType: "Miniseries", addedByAdmin: false },
      ],
    });
    expect(byId["u-grant"]).toMatchObject({
      earnedFrom: "admin",
      grants: [{ creditId: "g-u-grant", reason: "Async CEC check-in", grantedByName: "Core Lead" }],
    });
    expect(byId["u-none"].earnedFrom).toBe("none");
    expect(byId["u-fellow"]).toMatchObject({ attended: [], earnedFrom: "none" });
    expect(byId["u-blocked"]).toMatchObject({ completion: "NotComplete", note: "Reflection was blank", compliant: false });
  });

  it("uses the current roster for the current term, excluding staff", async () => {
    await complianceForTerm("term-26F");
    expect(mockPrisma.user.findMany.mock.calls[0][0].where).toEqual({
      membershipStatus: "Active",
      NOT: { adminMembership: { isStaff: true } },
    });
  });

  it("uses the selected term's assignments for another term", async () => {
    await complianceForTerm("term-26S");
    expect(mockPrisma.user.findMany.mock.calls[0][0].where).toEqual({
      daliMember: { isNot: null },
      OR: [
        { coreAssignments: { some: { termId: "term-26S" } } },
        { projectAssignments: { some: { termId: "term-26S" } } },
      ],
      NOT: { adminMembership: { isStaff: true } },
    });
    expect(currentTermMemberWhere).not.toHaveBeenCalled();
  });
});

describe("myCeStatus", () => {
  it("returns null for a Core alum", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ ...users[1], membershipStatus: "Alumni", adminMembership: null });
    expect(await myCeStatus("u-attend", "term-26F")).toBeNull();
  });

  it("returns null for full-time staff", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ ...users[0], adminMembership: { isStaff: true } });
    expect(await myCeStatus("u-none", "term-26F")).toBeNull();
  });

  it("returns the member's own row", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ ...users[1], adminMembership: null });
    mockPrisma.cECredit.findMany.mockResolvedValue([sessionCredit("u-attend", "s1", "Workshop")]);
    const row = await myCeStatus("u-attend", "term-26F");
    expect(row).toMatchObject({ userId: "u-attend", state: "reflection_due" });
  });

  it("signs an uploaded photo instead of returning the stored key", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ ...users[1], photoUrl: "uploads/ben.png", adminMembership: null });
    const row = await myCeStatus("u-attend", "term-26F");
    expect(row?.photoUrl).toBe("https://signed.example/uploads/ben.png");
  });
});

describe("ceOfferingsForTerm", () => {
  it("lists each workshop and miniseries in the term once, pointing at its first session", async () => {
    const start = new Date("2026-09-14");
    const end = new Date("2026-12-12");
    mockPrisma.term.findUnique.mockResolvedValue({ startDate: start, endDate: end });
    mockPrisma.educationSession.findMany.mockResolvedValue([
      { id: "s1", offeringId: "o1", offering: { title: "Product", type: "Miniseries" } },
      { id: "s2", offeringId: "o1", offering: { title: "Product", type: "Miniseries" } },
      { id: "s3", offeringId: "o2", offering: { title: "Portfolio", type: "Workshop" } },
    ]);
    expect(await ceOfferingsForTerm("term-26F")).toEqual([
      { offeringId: "o1", offeringTitle: "Product", offeringType: "Miniseries", firstSessionId: "s1" },
      { offeringId: "o2", offeringTitle: "Portfolio", offeringType: "Workshop", firstSessionId: "s3" },
    ]);
    expect(mockPrisma.educationSession.findMany.mock.calls[0][0]).toMatchObject({
      where: { datetime: { gte: start, lt: new Date("2026-12-13T05:00:00Z") }, offering: { type: { in: ["Workshop", "Miniseries"] } } },
      orderBy: { datetime: "asc" },
    });
  });

  it("is empty for an unknown term", async () => {
    mockPrisma.term.findUnique.mockResolvedValue(null);
    expect(await ceOfferingsForTerm("nope")).toEqual([]);
  });
});

describe("submitReflection", () => {
  const now = new Date("2026-11-10");
  const base = { userId: "u-1", termId: "term-26F", offeringId: "o1" as string | null, body: "  Learned a lot  ", now };

  beforeEach(() => {
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-26F", endDate: new Date("2026-12-12") });
    mockPrisma.cECredit.findFirst.mockResolvedValue({ sessionId: "s1" });
  });

  it("rejects an empty body", async () => {
    expect(await submitReflection({ ...base, body: "   " })).toMatchObject({ status: 400 });
    expect(mockPrisma.cEReflection.upsert).not.toHaveBeenCalled();
  });

  it("rejects an overly long body", async () => {
    expect(await submitReflection({ ...base, body: "x".repeat(5001) })).toMatchObject({ status: 400 });
  });

  it("rejects a term that doesn't exist", async () => {
    mockPrisma.term.findUnique.mockResolvedValue(null);
    expect(await submitReflection(base)).toMatchObject({ status: 404 });
  });

  it("rejects once the term has ended", async () => {
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-26F", endDate: new Date("2026-11-01") });
    expect(await submitReflection(base)).toMatchObject({ status: 400 });
    expect(mockPrisma.cEReflection.upsert).not.toHaveBeenCalled();
  });

  it("stays open through the last day of term in Eastern time", async () => {
    mockPrisma.term.findUnique.mockResolvedValue({ id: "term-26F", endDate: new Date("2026-11-25") });
    const at = (now: string) => submitReflection({ ...base, now: new Date(now) });
    expect(await at("2026-11-25T02:00:00Z")).toEqual({ ok: true });
    expect(await at("2026-11-26T04:00:00Z")).toEqual({ ok: true });
    expect(await at("2026-11-26T06:00:00Z")).toMatchObject({ status: 400 });
  });

  it("rejects an offering the member has no workshop or miniseries credit for that term", async () => {
    mockPrisma.cECredit.findFirst.mockResolvedValue(null);
    expect(await submitReflection(base)).toMatchObject({ status: 400 });
    expect(mockPrisma.cECredit.findFirst).toHaveBeenCalledWith({
      where: {
        userId: "u-1",
        termId: "term-26F",
        session: { offeringId: "o1", offering: { type: { in: ["Workshop", "Miniseries"] } } },
      },
      orderBy: { grantedAt: "asc" },
      select: { sessionId: true },
    });
    expect(mockPrisma.cEReflection.upsert).not.toHaveBeenCalled();
  });

  it("upserts one trimmed reflection per member per term, on the session of the matching credit", async () => {
    expect(await submitReflection(base)).toEqual({ ok: true });
    expect(mockPrisma.cEReflection.upsert).toHaveBeenCalledWith({
      where: { userId_termId: { userId: "u-1", termId: "term-26F" } },
      create: { userId: "u-1", termId: "term-26F", sessionId: "s1", body: "Learned a lot" },
      update: { sessionId: "s1", body: "Learned a lot" },
    });
  });

  it("accepts a reflection on an admin-granted credit with no session", async () => {
    mockPrisma.cECredit.findFirst.mockResolvedValue({ sessionId: null });
    expect(await submitReflection({ ...base, offeringId: null })).toEqual({ ok: true });
    expect(mockPrisma.cECredit.findFirst).toHaveBeenCalledWith({
      where: { userId: "u-1", termId: "term-26F", sessionId: null },
      orderBy: { grantedAt: "asc" },
      select: { sessionId: true },
    });
    expect(mockPrisma.cEReflection.upsert.mock.calls[0][0].create.sessionId).toBeNull();
  });

  it("rejects a session-less reflection without an admin grant", async () => {
    mockPrisma.cECredit.findFirst.mockResolvedValue(null);
    expect(await submitReflection({ ...base, offeringId: null })).toMatchObject({ status: 400 });
  });
});

describe("saveCeEdit", () => {
  const tx = prisma;
  const edit = (over: Partial<Parameters<typeof saveCeEdit>[0]> = {}) =>
    saveCeEdit({
      userId: "u-1",
      termId: "term-26F",
      earnedFrom: "none",
      completion: "auto",
      note: "",
      actorId: "core-1",
      ...over,
    });

  function seedMember(credits: unknown[], adminAdded: { id: string; sessionId: string | null }[] = []) {
    mockPrisma.user.findUnique.mockResolvedValue({ ...users[0], id: "u-1", adminMembership: null });
    mockPrisma.term.findUnique.mockImplementation(async (a: { select: Record<string, boolean> }) =>
      a.select.startDate
        ? { startDate: new Date("2026-09-14"), endDate: new Date("2026-12-12") }
        : { id: "term-26F" },
    );
    mockPrisma.educationSession.findMany.mockResolvedValue([
      { id: "s1", offeringId: "o-s1", offering: { title: "Portfolio", type: "Workshop" } },
      { id: "s2", offeringId: "o-s2", offering: { title: "Product", type: "Miniseries" } },
    ]);
    mockPrisma.cECredit.findMany.mockImplementation(async (a: { where: { grantedById?: unknown } }) =>
      a.where.grantedById
        ? adminAdded.map((c) => ({ ...c, session: c.sessionId ? { offeringId: `o-${c.sessionId}` } : null }))
        : credits,
    );
    mockPrisma.cECredit.create.mockResolvedValue({ id: "c-new" });
    (prisma.$transaction as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    );
  }

  it("rejects an unknown completion choice", async () => {
    expect(await edit({ completion: "Maybe" as never })).toMatchObject({ status: 400 });
  });

  it("404s for an unknown member", async () => {
    seedMember([]);
    mockPrisma.user.findUnique.mockResolvedValue(null);
    expect(await edit()).toMatchObject({ status: 404 });
  });

  it("records an admin-picked offering as a credit on its first session, with the note as its reason", async () => {
    seedMember([]);
    expect(await edit({ earnedFrom: "o-s2", note: "Signed in on paper" })).toEqual({ ok: true });
    expect(mockPrisma.cECredit.create).toHaveBeenCalledWith({
      data: { userId: "u-1", termId: "term-26F", grantedById: "core-1", sessionId: "s2", reason: "Signed in on paper" },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "education.cecredit.granted", entityId: "c-new", auditMetadata: { reason: "Signed in on paper" } }),
    );
    expect(mockPrisma.cETermOverride.upsert).toHaveBeenCalledWith({
      where: { userId_termId: { userId: "u-1", termId: "term-26F" } },
      create: { userId: "u-1", termId: "term-26F", completion: null, note: "Signed in on paper", setById: "core-1" },
      update: { completion: null, note: "Signed in on paper", setById: "core-1" },
    });
  });

  it("rejects an offering outside the term's workshops and miniseries", async () => {
    seedMember([]);
    expect(await edit({ earnedFrom: "o-other" })).toMatchObject({ status: 400 });
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
  });

  it("swaps an admin-added session for an admin grant", async () => {
    seedMember([sessionCredit("u-1", "s1", "Workshop", "Portfolio", "core-1")], [{ id: "c-u-1-s1", sessionId: "s1" }]);
    mockPrisma.cECredit.create.mockResolvedValue({ id: "g-new" });
    expect(await edit({ earnedFrom: "admin" })).toEqual({ ok: true });
    expect(mockPrisma.cECredit.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["c-u-1-s1"] } } });
    expect(mockPrisma.cECredit.create).toHaveBeenCalledWith({
      data: { userId: "u-1", termId: "term-26F", grantedById: "core-1", reason: "Granted by admin" },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "education.cecredit.revoked", entityId: "c-u-1-s1", data: { userId: "u-1" } }),
    );
    expect(emit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: "education.cecredit.granted", entityId: "g-new", data: { userId: "u-1", termId: "term-26F" } }),
    );
  });

  it("clears admin-added credits on No credit yet", async () => {
    seedMember([grantCredit("u-1")], [{ id: "g-u-1", sessionId: null }]);
    expect(await edit({ earnedFrom: "none" })).toEqual({ ok: true });
    expect(mockPrisma.cECredit.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["g-u-1"] } } });
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ type: "education.cecredit.revoked", entityId: "g-u-1" }));
    expect(emit).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ type: "education.cecredit.granted" }));
  });

  it("won't clear a real check-in", async () => {
    seedMember([sessionCredit("u-1", "s1", "Workshop")]);
    expect(await edit({ earnedFrom: "none" })).toMatchObject({ status: 400 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("leaves credits alone when the source didn't change", async () => {
    seedMember([sessionCredit("u-1", "s1", "Workshop"), grantCredit("u-1")]);
    expect(await edit({ earnedFrom: "o-s1", completion: "Complete" })).toEqual({ ok: true });
    expect(mockPrisma.cECredit.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.cECredit.create).not.toHaveBeenCalled();
    expect(mockPrisma.cETermOverride.upsert.mock.calls[0][0].create).toMatchObject({ completion: "Complete", note: null });
  });

  it("stores Mark not complete", async () => {
    seedMember([]);
    await edit({ completion: "NotComplete", note: "Blank reflection" });
    expect(mockPrisma.cETermOverride.upsert.mock.calls[0][0].update).toEqual({
      completion: "NotComplete",
      note: "Blank reflection",
      setById: "core-1",
    });
  });

  it("drops the override row when set back to Automatic with no note", async () => {
    seedMember([]);
    await edit({ completion: "auto", note: "  " });
    expect(mockPrisma.cETermOverride.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u-1", termId: "term-26F" },
    });
    expect(mockPrisma.cETermOverride.upsert).not.toHaveBeenCalled();
  });
});

describe("remindNonCompliant", () => {
  beforeEach(() => {
    vi.mocked(currentTerm).mockResolvedValue({ id: "term-26F" } as never);
    vi.mocked(currentTermMemberWhere).mockResolvedValue({} as never);
    mockPrisma.term.findUnique.mockResolvedValue({ code: "26F" });
    seedTerm();
  });

  it("tells each member the step they're missing and skips complete and marked members", async () => {
    const res = await remindNonCompliant({ termId: "term-26F", actorId: "core-1" });
    expect(res).toEqual({ reminded: 4, needSession: 2, needReflection: 2 });
    const call = vi.mocked(notify).mock.calls[0][0];
    expect(call.eventType).toBe("education.ce_reminder");
    expect(call.message.vars).toEqual({ itemTitle: "26F" });
    const byUser = Object.fromEntries(call.recipients.map((r) => [r.userId, r]));
    expect(Object.keys(byUser).sort()).toEqual(["u-attend", "u-fellow", "u-grant", "u-none"]);
    expect(byUser["u-attend"].vars?.itemDetail).toMatch(/reflection/);
    expect(byUser["u-none"].vars?.itemDetail).toMatch(/Attend a workshop or miniseries/);
    expect(byUser["u-none"].link).toBe("/education/ce-credit?term=term-26F");
  });

  it("sends nothing when everyone is complete", async () => {
    mockPrisma.user.findMany.mockResolvedValue([users[2]]);
    const res = await remindNonCompliant({ termId: "term-26F", actorId: "core-1" });
    expect(res.reminded).toBe(0);
    expect(notify).not.toHaveBeenCalled();
  });
});
