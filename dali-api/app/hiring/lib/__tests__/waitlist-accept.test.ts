import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

// Kept off the credential key so secret scanners don't read the fixture as a real one.
const ONE_TIME = vi.hoisted(() => "provisioned-once");

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn(async () => undefined) }));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn(async () => undefined) }));
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn(async () => ({ id: "om-1", deduped: false })),
  drainNow: vi.fn(async () => undefined),
}));
vi.mock("~/members/lib/membership.server", () => ({
  promoteToMember: vi.fn(async () => ({ created: true })),
}));
vi.mock("~/members/lib/provisioning.server", () => ({
  provisionNewMember: vi.fn(async () => ({
    workspace: { status: "ok", message: "" },
    slack: { status: "skipped", message: "" },
    github: { status: "skipped", message: "" },
    daliEmail: "ada.lovelace@dali.dartmouth.edu",
    daliTempPassword: ONE_TIME,
  })),
}));
vi.mock("~/members/lib/welcome.server", () => ({
  sendWelcome: vi.fn(async () => ({ notified: true })),
  acceptanceEmailVars: vi.fn(
    (
      provision: { daliEmail?: string | null; daliTempPassword?: string | null } | null,
      existingDaliEmail: string | null = null,
    ) => ({
      loginUrl: "https://os.test/login",
      slackUrl: "https://slack.test",
      daliEmail: provision?.daliEmail ?? existingDaliEmail ?? "email-pending",
      tempPassword: provision?.daliTempPassword ?? "password-fallback",
    }),
  ),
}));
vi.mock("~/hiring/lib/hiring-emails.server", () => ({ getHiringEmail: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { enqueueOutbound } from "~/lib/outbound.server";
import { logAuditEvent } from "~/lib/audit";
import { notify } from "~/lib/notify.server";
import { promoteToMember } from "~/members/lib/membership.server";
import { getHiringEmail } from "~/hiring/lib/hiring-emails.server";
import { acceptFromWaitlist } from "~/hiring/lib/waitlist.server";

// 11:59:59 PM Eastern, Monday June 8 2026.
const OFFER_BY = new Date("2026-06-09T03:59:59.999Z");

const db = prisma as any;

// The Accepted letter must carry the credential placeholders or the accept is
// refused, so the fixtures include them by default.
const CREDS = "Log in with {{daliEmail}} and {{tempPassword}}.";

function setupWaitlisted(
  opts: {
    startTermCode?: string | null;
    cycleTermCode?: string | null;
    offerRespondBy?: Date | null;
    startTermIds?: string[];
    applicants?: "Students" | "LabMembers";
    latestDecisionId?: string;
  } = {},
) {
  const tx = {
    applicationCycleStatusUpdate: { create: vi.fn() },
    $queryRaw: vi.fn(async () => []),
    decision: {
      create: vi.fn(async () => ({ id: "dec-released" })),
      update: vi.fn(),
      findFirst: vi.fn(async () => ({ id: "dec-waitlisted" })),
    },
    domainApplication: { findMany: vi.fn(async () => []), updateMany: vi.fn(async () => ({ count: 0 })) },
  };
  db.domainApplication = {
    findUnique: vi.fn(async () => ({
      id: "da-1",
      domain: { id: "dom-1", name: "Fullstack Development", displayName: "Fullstack Dev" },
      application: {
        id: "app-1",
        applicationCycleId: "cycle-1",
        userId: "applicant-1",
        user: { firstName: "Ada", dartmouthEmail: "ada@dartmouth.edu", netId: null },
        startTermId: opts.startTermCode ? `t-${opts.startTermCode}` : null,
        startTerm: opts.startTermCode ? { code: opts.startTermCode } : null,
        applicationCycle: {
          applicants: opts.applicants ?? "Students",
          offerRespondBy: opts.offerRespondBy ?? null,
          waitlistRespondBy: null,
          termId: opts.cycleTermCode ? `t-${opts.cycleTermCode}` : null,
          startTermIds: opts.startTermIds ?? [],
          term: opts.cycleTermCode ? { code: opts.cycleTermCode } : null,
        },
      },
      decisions: [{ id: "dec-waitlisted", type: "Waitlisted", waitlistRank: 1 }],
    })),
  };
  db.applicationCycleStatusUpdate = { findFirst: vi.fn(async () => ({ newStatus: "UnderReview" })) };
  db.$transaction = vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx));
  return tx;
}

function templates(letter: { subject: string; body: string }, withCreds = true) {
  vi.mocked(getHiringEmail).mockResolvedValue(
    withCreds ? { ...letter, body: `${letter.body} ${CREDS}` } : letter,
  );
}

function accept(source?: "staffing") {
  return acceptFromWaitlist({
    ...(source ? { source } : {}),
    domainApplicationId: "da-1",
    actorId: "lead-1",
    request: new Request("http://localhost/api/waitlist/da-1/accept", { method: "POST" }),
  });
}

function sentEmail() {
  return vi.mocked(enqueueOutbound).mock.calls[0]?.[0] as any;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("acceptFromWaitlist — acceptance email", () => {
  it("renders the provisioned credentials into the letter and appends the logo", async () => {
    setupWaitlisted({ startTermCode: "27W", offerRespondBy: OFFER_BY });
    templates({ subject: "Welcome, {{firstName}}", body: "You're in." });

    const result = await accept();
    expect(result).toMatchObject({ ok: true, releasedDecisionId: "dec-released" });
    expect(sentEmail().subject).toBe("Welcome, Ada");
    expect(sentEmail().bodyHtml).toContain(
      `Log in with ada.lovelace@dali.dartmouth.edu and ${ONE_TIME}.`,
    );
    expect(sentEmail().bodyHtml).toContain('class="mf-card"');
    expect(sentEmail().bodyHtml).not.toContain("Notification settings");
    expect(sentEmail().bodyText).toMatch(/DALI Lab · Dartmouth College$/);
  });

  it("names the domain by its full name in the letter", async () => {
    setupWaitlisted({ startTermCode: "27W", offerRespondBy: OFFER_BY });
    templates({ subject: "Welcome to {{domain}}", body: "You're in." });

    await accept();
    expect(sentEmail().subject).toBe("Welcome to Fullstack Development");
  });

  it("refuses before any write when the cycle offers a choice the applicant never made", async () => {
    const tx = setupWaitlisted({ startTermCode: null, cycleTermCode: "26F", startTermIds: ["t-27W", "t-27S"] });
    templates({ subject: "Welcome", body: "Starting in {{startTerm}}." });

    const result = await accept();
    expect(result).toMatchObject({ ok: false, reason: "email-vars" });
    expect((result as { message: string }).message).toMatch(/this applicant has no start term/);
    expect(tx.decision.create).not.toHaveBeenCalled();
  });

  it("fills {{startTerm}} and {{respondBy}} into the letter", async () => {
    setupWaitlisted({ startTermCode: "27W", cycleTermCode: "26F", offerRespondBy: OFFER_BY });
    templates({ subject: "Starting {{startTerm}}", body: "Reply by {{respondBy}}." });

    await accept();
    expect(sentEmail().subject).toBe("Starting 27W");
    expect(sentEmail().bodyHtml).toContain("Reply by Monday, June 8, 2026.");
  });

  it("falls back to the cycle's term when the applicant didn't pick one", async () => {
    setupWaitlisted({ startTermCode: null, cycleTermCode: "26F" });
    templates({ subject: "Welcome", body: "Starting in {{startTerm}}." });

    await accept();
    expect(sentEmail().bodyHtml).toContain("Starting in 26F.");
  });

  it("refuses before any write when the letter quotes {{respondBy}} and the cycle has no offer date", async () => {
    const tx = setupWaitlisted({ startTermCode: "27W" });
    templates({ subject: "Welcome", body: "Reply by {{respondBy}}." });

    const result = await accept();
    expect(result).toMatchObject({ ok: false, reason: "email-vars" });
    expect((result as any).message).toMatch(/no offer response date/);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.decision.create).not.toHaveBeenCalled();
    expect(promoteToMember).not.toHaveBeenCalled();
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });

  it("refuses before any write when the letter dropped a credential placeholder", async () => {
    const tx = setupWaitlisted({ startTermCode: "27W", offerRespondBy: OFFER_BY });
    templates({ subject: "Welcome", body: "Your email is {{daliEmail}}." }, false);

    const result = await accept();
    expect(result).toMatchObject({ ok: false, reason: "email-vars" });
    expect((result as any).message).toMatch(/\{\{tempPassword\}\}/);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.decision.create).not.toHaveBeenCalled();
    expect(promoteToMember).not.toHaveBeenCalled();
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });

  it("refuses once the offer deadline has passed, the usual case for a late waitlist accept", async () => {
    setupWaitlisted({ startTermCode: "27W", offerRespondBy: OFFER_BY });
    templates({ subject: "Welcome", body: "Reply by {{respondBy}}." });
    vi.setSystemTime(new Date("2026-07-01T12:00:00Z"));

    const result = await accept();
    expect(result).toMatchObject({ ok: false, reason: "email-vars" });
    expect((result as any).message).toMatch(/has passed/);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("accepts with no dates set when the letter uses no date token", async () => {
    setupWaitlisted();
    templates({ subject: "Welcome", body: "Hi {{firstName}}" });

    expect(await accept()).toMatchObject({ ok: true });
    expect(sentEmail().bodyHtml).toContain(
      `Log in with ada.lovelace@dali.dartmouth.edu and ${ONE_TIME}.`,
    );
  });
});

describe("acceptFromWaitlist, staffing flow", () => {
  it("refuses without writing when the latest released decision changed under the lock", async () => {
    const tx = setupWaitlisted();
    tx.decision.findFirst.mockResolvedValue({ id: "dec-someone-else" });
    templates({ subject: "Welcome", body: "Hi" });

    expect(await accept()).toEqual({
      ok: false,
      reason: "not-waitlisted",
      message: "Someone already accepted or removed them from the waitlist.",
    });
    expect(tx.decision.create).not.toHaveBeenCalled();
    expect(tx.domainApplication.updateMany).not.toHaveBeenCalled();
    expect(promoteToMember).not.toHaveBeenCalled();
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });

  it("closes the applicant's other open applications as accepted elsewhere", async () => {
    const tx = setupWaitlisted();
    templates({ subject: "Welcome", body: "Hi" });

    await accept();
    expect(tx.domainApplication.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ applicationId: "app-1", id: { not: "da-1" } }),
      data: expect.objectContaining({ closureReason: "AcceptedElsewhere" }),
    });
  });

  it("records the waitlists source by default and staffing when passed", async () => {
    setupWaitlisted();
    templates({ subject: "Welcome", body: "Hi" });

    await accept();
    await accept("staffing");
    const calls = vi.mocked(logAuditEvent).mock.calls.filter((c) => c[0].action === "waitlist.accept.effects");
    expect(calls[0][0].metadata).toMatchObject({ source: "waitlists", inAppNotified: false });
    expect(calls[1][0].metadata).toMatchObject({ source: "staffing" });
  });

  it("sends the in-app notification for a lab members cycle", async () => {
    setupWaitlisted({ applicants: "LabMembers" });
    templates({ subject: "Welcome", body: "Hi" });

    await accept("staffing");
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "hiring.core_decision",
        createdByUserId: "lead-1",
        recipients: [{ userId: "applicant-1" }],
      }),
    );
    const audit = vi.mocked(logAuditEvent).mock.calls.find((c) => c[0].action === "waitlist.accept.effects");
    expect(audit?.[0].metadata).toMatchObject({ inAppNotified: true });
  });

  it("does not notify in-app for a students cycle", async () => {
    setupWaitlisted();
    templates({ subject: "Welcome", body: "Hi" });
    await accept();
    expect(notify).not.toHaveBeenCalled();
  });
});
