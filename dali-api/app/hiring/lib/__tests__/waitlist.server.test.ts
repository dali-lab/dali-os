import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => true,
  getDownloadUrl: vi.fn(async (key: string) => `https://signed.example/${key}`),
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn(async () => undefined) }));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn(async () => undefined) }));
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn(async () => ({ id: "om-1", deduped: false })),
  drainNow: vi.fn(async () => undefined),
}));
vi.mock("~/members/lib/membership.server", () => ({ promoteToMember: vi.fn(async () => ({ created: true })) }));
vi.mock("~/members/lib/provisioning.server", () => ({
  provisionNewMember: vi.fn(async () => ({ daliEmail: "ada@dali.example.edu", daliTempPassword: "x" })),
}));
vi.mock("~/members/lib/welcome.server", () => ({
  sendWelcome: vi.fn(async () => ({ notified: true })),
  acceptanceEmailVars: vi.fn(() => ({
    loginUrl: "https://os.test/login",
    slackUrl: "https://slack.test",
    daliEmail: "ada@dali.example.edu",
    tempPassword: "x",
  })),
}));
vi.mock("~/hiring/lib/hiring-emails.server", () => ({ getHiringEmail: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { emit } from "~/lib/events/emit.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { promoteToMember } from "~/members/lib/membership.server";
import { getHiringEmail } from "~/hiring/lib/hiring-emails.server";
import {
  listActiveWaitlistEntries,
  acceptFromWaitlist,
  removeFromWaitlist,
  reorderWaitlist,
} from "~/hiring/lib/waitlist.server";

const db = prisma as any;
const request = new Request("http://localhost/api/waitlist", { method: "POST" });

const decision = (id: string, type: string, rank: number | null = null, at = "2026-05-01T00:00:00Z") => ({
  id,
  type,
  waitlistRank: rank,
  createdAt: new Date(at),
});

const candidate = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  domain: { id: "dom1", name: "design", displayName: "Design" },
  decisions: [decision(`dec-${id}`, "Waitlisted", 1)],
  application: {
    applicationCycleId: "c1",
    user: { id: `user-${id}`, firstName: "Ada", lastName: "Lovelace", dartmouthEmail: "ada@example.edu" },
    applicationCycle: {
      id: "c1",
      name: "26F",
      applicants: "Students",
      termId: null,
      startTermIds: [],
      statusUpdates: [{ newStatus: "Completed" }],
    },
  },
  ...over,
});

let tx: any;

beforeEach(() => {
  vi.clearAllMocks();
  tx = {
    applicationCycleStatusUpdate: { create: vi.fn() },
    $queryRaw: vi.fn(async () => []),
    decision: {
      create: vi.fn(async () => ({ id: "dec-released" })),
      update: vi.fn(),
      findFirst: vi.fn(async () => ({ id: "dec-wl" })),
    },
    domainApplication: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn(async () => ({ count: 0 })) },
  };
  db.$transaction = vi.fn(async (fn: (t: any) => unknown) => fn(tx));
  db.domainApplication = { findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn() };
  db.applicationCycleStatusUpdate = { findFirst: vi.fn().mockResolvedValue({ newStatus: "UnderReview" }) };
});

describe("listActiveWaitlistEntries", () => {
  it("lists a domain application only while its latest Released decision is still Waitlisted", async () => {
    db.domainApplication.findMany.mockResolvedValue([
      candidate("still"),
      candidate("accepted", { decisions: [decision("d2", "Accepted")] }),
      candidate("none", { decisions: [] }),
    ]);

    const entries = await listActiveWaitlistEntries();

    expect(entries.map((e) => e.domainApplicationId)).toEqual(["still"]);
    expect(entries[0]).toMatchObject({
      decisionId: "dec-still",
      rank: 1,
      applicant: { userId: "user-still", firstName: "Ada", dartmouthEmail: "ada@example.edu" },
      cycle: { id: "c1", name: "26F", applicants: "Students", status: "Completed" },
    });
  });

  it("sorts by domain display name, then rank, and puts unranked entries last", async () => {
    const inDomain = (id: string, displayName: string, rank: number | null) =>
      candidate(id, {
        domain: { id: displayName, name: displayName.toLowerCase(), displayName },
        decisions: [decision(`dec-${id}`, "Waitlisted", rank)],
      });
    db.domainApplication.findMany.mockResolvedValue([
      inDomain("dev-unranked", "Dev", null),
      inDomain("dev-2", "Dev", 2),
      inDomain("design-1", "Design", 1),
      inDomain("dev-1", "Dev", 1),
    ]);

    const entries = await listActiveWaitlistEntries();

    expect(entries.map((e) => e.domainApplicationId)).toEqual(["design-1", "dev-1", "dev-2", "dev-unranked"]);
    expect(entries.map((e) => e.rank)).toEqual([1, 1, 2, 3]);
  });

  it("gives several unranked people their own spots after the last ranked one, earliest waitlisted first", async () => {
    db.domainApplication.findMany.mockResolvedValue([
      candidate("later", { decisions: [decision("d-later", "Waitlisted", null, "2026-05-03T00:00:00Z")] }),
      candidate("earlier", { decisions: [decision("d-earlier", "Waitlisted", null, "2026-05-02T00:00:00Z")] }),
      candidate("ranked", { decisions: [decision("d-ranked", "Waitlisted", 4, "2026-05-04T00:00:00Z")] }),
    ]);

    const entries = await listActiveWaitlistEntries();

    expect(entries.map((e) => [e.domainApplicationId, e.rank, e.savedRank])).toEqual([
      ["ranked", 4, 4],
      ["earlier", 5, null],
      ["later", 6, null],
    ]);
  });

  it("keeps an unranked person's spot the same when filtered to their cycle", async () => {
    const other = candidate("other", { decisions: [decision("d-other", "Waitlisted", 2)] });
    other.application.applicationCycle.id = "c2";
    db.domainApplication.findMany.mockResolvedValue([
      other,
      candidate("mine", { decisions: [decision("d-mine", "Waitlisted")] }),
    ]);

    const entries = await listActiveWaitlistEntries({ cycleId: "c1" });

    expect(entries.map((e) => [e.domainApplicationId, e.rank])).toEqual([["mine", 3]]);
  });

  it("signs an uploaded applicant photo instead of passing the stored key", async () => {
    const withPhoto = candidate("p");
    withPhoto.application.user = { ...withPhoto.application.user, photoUrl: "uploads/ada.png" } as typeof withPhoto.application.user;
    db.domainApplication.findMany.mockResolvedValue([withPhoto]);

    const [entry] = await listActiveWaitlistEntries();

    expect(entry.applicant.photoUrl).toBe("https://signed.example/uploads/ada.png");
  });

  it("defaults the cycle status to Draft when it has no status updates", async () => {
    const c = candidate("x");
    c.application.applicationCycle.statusUpdates = [];
    db.domainApplication.findMany.mockResolvedValue([c]);

    expect((await listActiveWaitlistEntries())[0].cycle.status).toBe("Draft");
  });

  it("queries only the domain when asked, and the whole domain even when a cycle is given", async () => {
    await listActiveWaitlistEntries({ cycleId: "c9", domainId: "d9" });

    expect(db.domainApplication.findMany.mock.calls[0][0].where).toEqual({
      decisions: { some: { stage: "Released", type: "Waitlisted" } },
      domainId: "d9",
    });
  });
});

describe("acceptFromWaitlist, guard paths and side effects", () => {
  const accept = () => acceptFromWaitlist({ domainApplicationId: "da1", actorId: "lead", request });
  const waitlistedDa = (over: Record<string, unknown> = {}) => ({
    id: "da1",
    domain: { id: "dom1", name: "design", displayName: "Design" },
    application: {
      applicationCycleId: "c1",
      userId: "applicant",
      user: { firstName: "Ada", dartmouthEmail: "ada@example.edu", netId: null },
      startTermId: null,
      startTerm: null,
      applicationCycle: { applicants: "Students", offerRespondBy: null, waitlistRespondBy: null, termId: null, startTermIds: [], term: null },
    },
    decisions: [decision("dec-wl", "Waitlisted", 2)],
    ...over,
  });

  beforeEach(() => {
    db.domainApplication.findUnique.mockResolvedValue(waitlistedDa());
    vi.mocked(getHiringEmail).mockResolvedValue({ subject: "Welcome", body: "Hi {{daliEmail}} {{tempPassword}}" } as any);
  });

  it("reports not-found", async () => {
    db.domainApplication.findUnique.mockResolvedValue(null);

    expect(await accept()).toMatchObject({ ok: false, reason: "not-found" });
  });

  it("reports no-domain", async () => {
    db.domainApplication.findUnique.mockResolvedValue(waitlistedDa({ domain: null }));

    expect(await accept()).toMatchObject({ ok: false, reason: "no-domain" });
  });

  it.each([
    ["no released decision", []],
    ["a latest decision that is no longer Waitlisted", [decision("d", "Accepted")]],
  ])("refuses someone with %s and writes nothing", async (_l, decisions) => {
    db.domainApplication.findUnique.mockResolvedValue(waitlistedDa({ decisions }));

    expect(await accept()).toMatchObject({ ok: false, reason: "not-waitlisted" });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(promoteToMember).not.toHaveBeenCalled();
  });

  it("refuses before any write when no Accepted email is written", async () => {
    vi.mocked(getHiringEmail).mockResolvedValue(null as any);

    expect(await accept()).toMatchObject({ ok: false, reason: "no-email-binding" });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("appends an Accepted Released decision that points at the waitlisted one, as the actor", async () => {
    const res = await accept();

    expect(res).toEqual({ ok: true, releasedDecisionId: "dec-released", cycleReopened: false });
    expect(tx.decision.create).toHaveBeenCalledWith({
      data: {
        domainApplicationId: "da1",
        type: "Accepted",
        stage: "Released",
        madeById: "lead",
        notes: "Accepted off the waitlist.",
        parentDecisionId: "dec-wl",
      },
    });
    expect(tx.applicationCycleStatusUpdate.create).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "hiring.waitlist.accepted",
      entityId: "dec-released",
      actor: { kind: "member", userId: "lead" },
      data: {
        cycleId: "c1",
        domainApplicationId: "da1",
        decisionType: "Accepted",
        parentDecisionId: "dec-wl",
        domainId: "dom1",
        acceptedFromRank: 2,
        cycleReopened: false,
      },
      auditMetadata: { decisionId: "dec-released" },
      request,
    });
  });

  it("promotes the applicant at P1 in the domain and emails them once, keyed by domain application", async () => {
    await accept();

    expect(promoteToMember).toHaveBeenCalledWith({ userId: "applicant", domainId: "dom1", level: "P1", actorId: "lead" });
    expect(vi.mocked(enqueueOutbound).mock.calls[0][0]).toMatchObject({
      dedupKey: "hiring.waitlist.accept:da1",
      target: "ada@example.edu",
      recipientUserId: "applicant",
      eventType: "hiring.waitlist.accept",
    });
    expect(drainNow).toHaveBeenCalledWith(["om-1"]);
  });

  it("reopens a Completed cycle for the write and completes it again afterwards", async () => {
    db.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Completed" });

    const res = await accept();

    expect(res).toMatchObject({ ok: true, cycleReopened: true });
    expect(tx.applicationCycleStatusUpdate.create.mock.calls.map(([a]: any) => a.data.newStatus)).toEqual([
      "UnderReview",
      "Completed",
    ]);
    expect(tx.applicationCycleStatusUpdate.create.mock.calls[0][0].data).toMatchObject({ applicationCycleId: "c1", userId: "lead" });
    expect(vi.mocked(emit).mock.calls.map(([, a]) => a.type)).toEqual([
      "hiring.cycle.status_changed",
      "hiring.cycle.status_changed",
      "hiring.waitlist.accepted",
    ]);
  });

  it("still returns ok and keeps the decision when promotion fails", async () => {
    vi.mocked(promoteToMember).mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await accept()).toMatchObject({ ok: true });
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "hiring.waitlist.accepted" }));
    expect(vi.mocked(logAuditEvent).mock.calls[0][0]).toMatchObject({ action: "waitlist.accept.effects" });
  });

  it("closes the rank gap the accepted applicant leaves, across the domain", async () => {
    tx.domainApplication.findMany.mockResolvedValue([
      { decisions: [decision("dec-a", "Waitlisted", 1)] },
      { decisions: [decision("dec-b", "Waitlisted", 3)] },
      { decisions: [decision("dec-c", "Accepted", null)] },
      { decisions: [decision("dec-d", "Waitlisted", null)] },
    ]);

    await accept();

    expect(tx.domainApplication.findMany.mock.calls[0][0].where).toMatchObject({ domainId: "dom1" });
    expect(tx.decision.update.mock.calls.map(([a]: any) => a)).toEqual([{ where: { id: "dec-b" }, data: { waitlistRank: 2 } }]);
  });

  it("audits the side effects without the one-time password", async () => {
    await accept();

    const audit = vi.mocked(logAuditEvent).mock.calls[0][0] as any;
    expect(audit).toMatchObject({
      action: "waitlist.accept.effects",
      userId: "lead",
      targetId: "dec-released",
      metadata: { emailSent: true, memberPromoted: true },
    });
    expect(JSON.stringify(audit)).not.toContain("daliTempPassword");
  });
});

describe("removeFromWaitlist", () => {
  const remove = () => removeFromWaitlist({ domainApplicationId: "da1", actorId: "lead", request });
  const da = (over: Record<string, unknown> = {}, applicants = "Students", user: Record<string, unknown> = {}) => ({
    id: "da1",
    domain: { id: "dom1", name: "UI/UX Design", displayName: "Design" },
    application: {
      applicationCycleId: "c1",
      userId: "applicant",
      applicationCycle: { applicants },
      user: { firstName: "Ada", dartmouthEmail: "ada@example.edu", netId: null, ...user },
    },
    decisions: [decision("dec-wl", "Waitlisted", 2)],
    ...over,
  });

  beforeEach(() => {
    db.domainApplication.findUnique.mockResolvedValue(da());
    vi.mocked(getHiringEmail).mockResolvedValue({ subject: "Still interested, {{firstName}}?", body: "Reapply to {{domain}}." } as any);
  });

  it("reports not-found, no-domain and not-waitlisted without writing", async () => {
    db.domainApplication.findUnique.mockResolvedValueOnce(null);
    expect(await remove()).toMatchObject({ ok: false, reason: "not-found" });

    db.domainApplication.findUnique.mockResolvedValueOnce(da({ domain: null }));
    expect(await remove()).toMatchObject({ ok: false, reason: "no-domain" });

    db.domainApplication.findUnique.mockResolvedValueOnce(da({ decisions: [decision("d", "Rejected")] }));
    expect(await remove()).toMatchObject({ ok: false, reason: "not-waitlisted" });

    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("appends a Rejected Released decision as the actor, linked to the waitlisted one", async () => {
    const res = await remove();

    expect(res).toEqual({ ok: true, releasedDecisionId: "dec-released", emailSent: true });
    expect(tx.decision.create).toHaveBeenCalledWith({
      data: {
        domainApplicationId: "da1",
        type: "Rejected",
        stage: "Released",
        madeById: "lead",
        notes: "Removed from the waitlist.",
        parentDecisionId: "dec-wl",
      },
    });
  });

  it("invites a Students applicant to reapply with the continued interest email", async () => {
    await remove();

    expect(vi.mocked(enqueueOutbound).mock.calls[0][0]).toMatchObject({
      dedupKey: "hiring.waitlist.remove:dec-released",
      target: "ada@example.edu",
      recipientUserId: "applicant",
      subject: "Still interested, Ada?",
      eventType: "hiring.waitlist.remove",
    });
    expect((vi.mocked(enqueueOutbound).mock.calls[0][0] as any).bodyHtml).toContain("Reapply to UI/UX Design.");
    expect((vi.mocked(enqueueOutbound).mock.calls[0][0] as any).bodyHtml).toContain('class="mf-card"');
    expect((vi.mocked(enqueueOutbound).mock.calls[0][0] as any).bodyHtml).not.toContain("Notification settings");
    expect((vi.mocked(enqueueOutbound).mock.calls[0][0] as any).bodyText).toMatch(/DALI Lab · Dartmouth College$/);
    expect(drainNow).toHaveBeenCalledWith(["om-1"]);
  });

  it.each(["Interns", "LabMembers"])("sends a %s applicant no email", async (applicants) => {
    db.domainApplication.findUnique.mockResolvedValue(da({}, applicants));

    const res = await remove();

    expect(res).toMatchObject({ ok: true, emailSent: false });
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });

  it("sends no email when the continued interest email has not been written", async () => {
    vi.mocked(getHiringEmail).mockResolvedValue(null as any);

    expect(await remove()).toMatchObject({ ok: true, emailSent: false });
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });

  it("falls back to the netId address", async () => {
    db.domainApplication.findUnique.mockResolvedValue(da({}, "Students", { dartmouthEmail: null, netId: "f00abcd" }));

    await remove();

    expect((vi.mocked(enqueueOutbound).mock.calls[0][0] as any).target).toBe("f00abcd@dartmouth.edu");
  });

  it("audits the email outcome in a remove effects row", async () => {
    await remove();
    expect(logAuditEvent).toHaveBeenCalledExactlyOnceWith({
      action: "waitlist.remove.effects",
      userId: "lead",
      targetId: "dec-released",
      metadata: { decisionId: "dec-released", emailSent: true },
      request,
    });
  });

  it("audits emailSent false when no email went out", async () => {
    db.domainApplication.findUnique.mockResolvedValue(da({}, "Interns"));
    await remove();
    expect(vi.mocked(logAuditEvent).mock.calls[0]![0]).toMatchObject({ metadata: { emailSent: false } });
  });

  it("reports emailSent false when the outbox deduped the message", async () => {
    vi.mocked(enqueueOutbound).mockResolvedValueOnce({ id: "om-1", deduped: true } as any);

    expect(await remove()).toMatchObject({ ok: true, emailSent: false });
  });

  it("keeps them removed when the email fails", async () => {
    vi.mocked(enqueueOutbound).mockRejectedValueOnce(new Error("smtp"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await remove()).toMatchObject({ ok: true, emailSent: false });
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "hiring.waitlist.removed" }));
  });

  it("compacts the domain's ranks and audits the rank they left", async () => {
    tx.domainApplication.findMany.mockResolvedValue([
      { decisions: [decision("dec-a", "Waitlisted", 1)] },
      { decisions: [decision("dec-b", "Waitlisted", 3)] },
    ]);

    await remove();

    expect(tx.decision.update).toHaveBeenCalledWith({ where: { id: "dec-b" }, data: { waitlistRank: 2 } });
    expect(tx.decision.update).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "hiring.waitlist.removed",
      entityId: "dec-released",
      actor: { kind: "member", userId: "lead" },
      data: {
        cycleId: "c1",
        domainApplicationId: "da1",
        decisionType: "Rejected",
        parentDecisionId: "dec-wl",
        domainId: "dom1",
        removedFromRank: 2,
      },
      auditMetadata: { decisionId: "dec-released" },
      request,
    });
  });
});

describe("reorderWaitlist", () => {
  const entry = (id: string, rank: number | null, applicants = "Students") =>
    candidate(id, {
      decisions: [decision(`dec-${id}`, "Waitlisted", rank)],
      application: {
        ...candidate(id).application,
        applicationCycle: { id: "c1", name: "26F", applicants, termId: null, startTermIds: [], statusUpdates: [] },
      },
    });
  const reorder = (order: string[], visible: (e: any) => boolean = () => true) =>
    reorderWaitlist({ domainId: "dom1", order, visible, actorId: "lead", request });

  beforeEach(() => {
    db.domainApplication.findMany.mockResolvedValue([entry("a", 1), entry("b", 2), entry("c", 3)]);
  });

  it("renumbers 1..N in the given order and skips entries whose rank already matches", async () => {
    const res = await reorder(["c", "b", "a"]);

    expect(res).toEqual({ ok: true });
    expect(tx.decision.update.mock.calls.map(([a]: any) => a)).toEqual([
      { where: { id: "dec-c" }, data: { waitlistRank: 1 } },
      { where: { id: "dec-a" }, data: { waitlistRank: 3 } },
    ]);
  });

  it("saves a rank for an unranked person even when their spot doesn't change", async () => {
    db.domainApplication.findMany.mockResolvedValue([entry("a", 1), entry("b", 2), entry("c", null)]);

    expect(await reorder(["b", "a", "c"])).toEqual({ ok: true });

    expect(tx.decision.update).toHaveBeenCalledWith({ where: { id: "dec-c" }, data: { waitlistRank: 3 } });
  });

  it("audits the before and after order", async () => {
    await reorder(["b", "a", "c"]);

    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "hiring.waitlist.reordered",
      entityId: "dom1",
      actor: { kind: "member", userId: "lead" },
      data: { domainId: "dom1", order: ["b", "a", "c"] },
      auditMetadata: {
        before: [
          { domainApplicationId: "a", rank: 1 },
          { domainApplicationId: "b", rank: 2 },
          { domainApplicationId: "c", rank: 3 },
        ],
      },
      request,
    });
  });

  it.each([
    ["a missing entry", ["a", "b"]],
    ["an unknown id", ["a", "b", "zzz"]],
    ["a duplicated id", ["a", "a", "b"]],
    ["an extra entry", ["a", "b", "c", "d"]],
  ])("rejects %s as stale without writing", async (_l, order) => {
    const res = await reorder(order);

    expect(res).toMatchObject({ ok: false, reason: "stale" });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("only considers entries the caller may see, so hidden ones keep their ranks", async () => {
    db.domainApplication.findMany.mockResolvedValue([entry("a", 1), entry("lab", 2, "LabMembers"), entry("c", 3)]);
    const visible = (e: any) => e.cycle.applicants !== "LabMembers";

    expect(await reorder(["a", "lab", "c"], visible)).toMatchObject({ ok: false, reason: "stale" });

    expect(await reorder(["c", "a"], visible)).toEqual({ ok: true });
    expect(tx.decision.update.mock.calls.map(([a]: any) => a)).toEqual([
      { where: { id: "dec-c" }, data: { waitlistRank: 1 } },
      { where: { id: "dec-a" }, data: { waitlistRank: 2 } },
    ]);
  });
});
