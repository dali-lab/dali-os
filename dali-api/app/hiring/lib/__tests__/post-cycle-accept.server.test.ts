import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn(async () => undefined) }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  withEvents: vi.fn(async (fn: (tx: unknown) => unknown) => fn(txRef.current)),
}));
vi.mock("~/hiring/lib/cycle-status.server", () => ({ recordCycleStatus: vi.fn(async () => undefined) }));
vi.mock("~/hiring/lib/application-status.server", () => ({
  submitApplication: vi.fn(async () => ({ firstSubmission: true })),
}));
vi.mock("~/hiring/lib/domain-application-write.server", () => ({
  createDomainApplication: vi.fn(async () => "da-new"),
  updateDomainApplication: vi.fn(async () => undefined),
}));
vi.mock("~/hiring/lib/decisions.server", () => ({
  releaseDecision: vi.fn(async () => ({ id: "dec-released" })),
}));
vi.mock("~/hiring/lib/applicant-groups.server", () => ({ applicantGroup: vi.fn(() => ({ onAccept: vi.fn() })) }));
vi.mock("~/hiring/lib/hiring-emails.server", () => ({ getHiringEmail: vi.fn() }));

const txRef = vi.hoisted(() => ({ current: null as unknown }));

import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { recordCycleStatus } from "~/hiring/lib/cycle-status.server";
import { submitApplication } from "~/hiring/lib/application-status.server";
import { createDomainApplication, updateDomainApplication } from "~/hiring/lib/domain-application-write.server";
import { releaseDecision } from "~/hiring/lib/decisions.server";
import { getHiringEmail } from "~/hiring/lib/hiring-emails.server";
import { acceptAfterCycle, lookupApplicant, type AcceptInput } from "~/hiring/lib/post-cycle-accept.server";

const db = prisma as any;
const request = new Request("http://localhost/api/hiring/cycles/cycle-1/accept-after-cycle", { method: "POST" });

const q = (key: string, label: string, required = true) => ({ key, type: "text", required, data: { label } });
const GENERAL_LATEST = [q("study", "What are you studying?"), q("why", "Why DALI?")];
const GENERAL_PINNED = [q("study-old", "Major?")];
const CHALLENGE = [q("link", "Your mockups")];

function cycleRow(over: Record<string, unknown> = {}) {
  return {
    id: "cycle-1",
    name: "Winter 2027",
    applicants: "Students",
    hasChallenges: true,
    applicationFormId: "form-app",
    termId: "t-26F",
    startTermIds: [],
    offerRespondBy: null,
    waitlistRespondBy: null,
    term: { code: "26F" },
    domains: [{ domain: { id: "dom-ux", name: "UIUX", displayName: "UI/UX Design" } }],
    domainChallengeForms: [
      {
        domainId: "dom-ux",
        formId: "form-ux",
        form: { name: "UI/UX challenge", versions: [{ id: "fv-ux-3", questions: CHALLENGE }] },
      },
    ],
    ...over,
  };
}

let tx: any;
function setup(opts: {
  cycle?: Record<string, unknown> | null;
  status?: string;
  user?: Record<string, unknown> | null;
  application?: Record<string, unknown> | null;
  email?: { subject: string; body: string } | null;
} = {}) {
  tx = {
    user: { create: vi.fn(async () => ({ id: "user-new" })), update: vi.fn(async () => ({})) },
    application: {
      create: vi.fn(async () => ({ id: "app-new" })),
      update: vi.fn(async () => ({ id: "app-existing" })),
    },
    decision: { create: vi.fn(async (args: any) => ({ id: "dec-final", ...args.data })) },
  };
  txRef.current = tx;
  db.applicationCycle = { findUnique: vi.fn(async () => (opts.cycle === null ? null : cycleRow(opts.cycle))) };
  db.applicationCycleStatusUpdate = {
    findFirst: vi.fn(async () => ({ newStatus: opts.status ?? "Completed" })),
  };
  db.formVersion = { findFirst: vi.fn(async () => ({ id: "fv-app-7", questions: GENERAL_LATEST })) };
  db.user = {
    findFirst: vi.fn(async () => opts.user ?? null),
    findUniqueOrThrow: vi.fn(async () => ({
      firstName: "Ada",
      dartmouthEmail: "ada.park.30@dartmouth.edu",
      daliEmail: null,
      netId: null,
    })),
  };
  db.application = { findUnique: vi.fn(async () => opts.application ?? null) };
  db.term = { findUnique: vi.fn(async ({ where }: any) => ({ code: where.id.slice(2) })) };
  vi.mocked(getHiringEmail).mockResolvedValue(
    opts.email === undefined
      ? { subject: "Welcome, {{firstName}}", body: "Log in with {{daliEmail}} and {{tempPassword}}." }
      : (opts.email as any),
  );
}

function input(over: Partial<AcceptInput> = {}): AcceptInput {
  return {
    cycleId: "cycle-1",
    email: "Ada.Park.30@dartmouth.edu",
    firstName: "Ada",
    lastName: "Park",
    domainId: "dom-ux",
    challengeFormId: null,
    startTermId: null,
    answers: { study: "Computer Science", why: "Small teams" },
    challengeAnswers: { link: "https://example.com/mockups" },
    note: "UI/UX was short after the waitlist ran out.",
    ...over,
  };
}

function existingApplication(over: Record<string, unknown> = {}) {
  return {
    id: "app-existing",
    answers: { "study-old": "CS" },
    startTermId: null,
    applicationFormVersionId: "fv-app-2",
    applicationFormVersion: { questions: GENERAL_PINNED },
    statusUpdates: [],
    domainApplications: [],
    ...over,
  };
}

function da(over: Record<string, unknown>) {
  return {
    id: "da-1",
    domainId: "dom-ux",
    selected: true,
    closureReason: null,
    answers: {},
    challengeFormVersionId: null,
    challengeFormVersion: null,
    domain: { name: "UIUX", displayName: "UI/UX Design" },
    decisions: [],
    ...over,
  };
}

const nothingWritten = () => {
  expect(tx?.application.create ?? vi.fn()).not.toHaveBeenCalled();
  expect(releaseDecision).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.clearAllMocks();
  tx = undefined;
});

describe("acceptAfterCycle", () => {
  it("creates the applicant, their application on the latest form version, and releases through releaseDecision", async () => {
    setup({ status: "UnderReview" });
    const result = await acceptAfterCycle(input(), "core-1", request);

    expect(result).toEqual({ ok: true, applicationId: "app-new", releasedDecisionId: "dec-released", userCreated: true });
    expect(tx.user.create).toHaveBeenCalledWith({
      data: { firstName: "Ada", lastName: "Park", dartmouthEmail: "ada.park.30@dartmouth.edu", email: "ada.park.30@dartmouth.edu" },
      select: { id: true },
    });
    expect(tx.application.create).toHaveBeenCalledWith({
      data: {
        userId: "user-new",
        applicationCycleId: "cycle-1",
        applicationFormVersionId: "fv-app-7",
        answers: { study: "Computer Science", why: "Small teams" },
        startTermId: null,
        hiringNote: "UI/UX was short after the waitlist ran out.",
        addedById: "core-1",
      },
      select: { id: true },
    });
    const daArgs = vi.mocked(createDomainApplication).mock.calls[0][0];
    expect(daArgs.data).toMatchObject({
      applicationId: "app-new",
      domainId: "dom-ux",
      selected: true,
      challengeFormVersionId: "fv-ux-3",
      answers: { link: "https://example.com/mockups" },
    });
    expect(daArgs.data.submittedAt).toBeInstanceOf(Date);
    expect(submitApplication).toHaveBeenCalledWith(
      expect.objectContaining({ applicationId: "app-new", cycleId: "cycle-1", domainIds: ["dom-ux"] }),
      tx,
    );
    expect(tx.decision.create).toHaveBeenCalledWith({
      data: {
        domainApplicationId: "da-new",
        type: "Accepted",
        stage: "Final",
        madeById: "core-1",
        notes: "Accepted after the cycle.",
      },
    });
    const release = vi.mocked(releaseDecision).mock.calls[0][0];
    expect(release.slot).toBe("decision:Accepted");
    expect(release.decision.id).toBe("dec-final");
    expect(release.domainApp).toMatchObject({ id: "da-new", applicationId: "app-new", application: { userId: "user-new" } });
    expect(release.targetDomain.id).toBe("dom-ux");
    expect(recordCycleStatus).not.toHaveBeenCalled();
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "application.accept-after-cycle", targetId: "app-new" }),
    );
  });

  it("reopens a Completed cycle for the release and completes it again", async () => {
    setup({ status: "Completed" });
    await acceptAfterCycle(input(), "core-1", request);
    const statuses = vi.mocked(recordCycleStatus).mock.calls.map((c) => c[1].newStatus);
    expect(statuses).toEqual(["UnderReview", "Completed"]);
    expect(vi.mocked(recordCycleStatus).mock.invocationCallOrder[1]).toBeGreaterThan(
      vi.mocked(releaseDecision).mock.invocationCallOrder[0],
    );
  });

  it("completes the cycle again even when the release throws", async () => {
    setup({ status: "Completed" });
    vi.mocked(releaseDecision).mockRejectedValueOnce(new Error("provisioning down"));
    await expect(acceptAfterCycle(input(), "core-1", request)).rejects.toThrow("provisioning down");
    expect(vi.mocked(recordCycleStatus).mock.calls.at(-1)?.[1].newStatus).toBe("Completed");
  });

  it("refuses a cycle that is still open, and a cycle that isn't for students", async () => {
    setup({ status: "Open" });
    expect(await acceptAfterCycle(input(), "core-1", request)).toMatchObject({ ok: false, status: 409 });
    setup({ cycle: { applicants: "LabMembers" }, status: "Completed" });
    expect(await acceptAfterCycle(input(), "core-1", request)).toMatchObject({ ok: false, status: 409 });
    expect(releaseDecision).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing cycle", async () => {
    setup({ cycle: null });
    expect(await acceptAfterCycle(input(), "core-1", request)).toMatchObject({ ok: false, status: 404 });
  });

  it.each([
    ["a non-Dartmouth email", { email: "ada@gmail.com" }, "Enter their @dartmouth.edu email."],
    ["a missing last name", { lastName: " " }, "Enter their first and last name."],
    ["a blank note", { note: "  " }, "Say why they're being accepted after the cycle."],
    ["a domain the cycle didn't hire for", { domainId: "dom-other" }, "Pick a domain this cycle hired for."],
  ])("rejects %s", async (_label, over, error) => {
    setup();
    expect(await acceptAfterCycle(input(over), "core-1", request)).toEqual({ ok: false, status: 400, error });
    nothingWritten();
  });

  it("saves blank required answers and over-limit answers as given", async () => {
    setup();
    db.formVersion.findFirst.mockResolvedValue({
      id: "fv-app-7",
      questions: [
        { key: "why", type: "textarea", required: true, data: { label: "Why DALI?", maxWords: 3 } },
        { key: "skills", type: "skills_rating", required: true, data: { label: "Rate your skills", options: ["Figma"] } },
      ],
    });
    const why = "I love rectangles and the teams that build with them.";
    const result = await acceptAfterCycle(input({ answers: { why }, challengeAnswers: {} }), "core-1", request);
    expect(result).toMatchObject({ ok: true });
    expect(tx.application.create.mock.calls[0][0].data.answers).toEqual({ why });
    expect(vi.mocked(createDomainApplication).mock.calls[0][0].data.answers).toEqual({});
  });

  it("requires a start term when the cycle offers a choice, and records the one picked", async () => {
    setup({ cycle: { startTermIds: ["t-27W", "t-27S"] } });
    expect(await acceptAfterCycle(input(), "core-1", request)).toEqual({
      ok: false,
      status: 400,
      error: "Pick the term they start in.",
    });
    expect(await acceptAfterCycle(input({ startTermId: "t-99X" }), "core-1", request)).toMatchObject({ status: 400 });

    setup({ cycle: { startTermIds: ["t-27W", "t-27S"] } });
    await acceptAfterCycle(input({ startTermId: "t-27S" }), "core-1", request);
    expect(tx.application.create.mock.calls[0][0].data.startTermId).toBe("t-27S");
    expect(vi.mocked(releaseDecision).mock.calls[0][0].dateVars).toMatchObject({ startTerm: "27S" });
  });

  it("asks which challenge when the domain has more than one", async () => {
    const second = { domainId: "dom-ux", formId: "form-ux-2", form: { name: "Alt", versions: [{ id: "fv-alt", questions: [] }] } };
    setup({ cycle: { domainChallengeForms: [cycleRow().domainChallengeForms[0], second] } });
    expect(await acceptAfterCycle(input(), "core-1", request)).toEqual({
      ok: false,
      status: 400,
      error: "Pick which challenge they did.",
    });
    await acceptAfterCycle(input({ challengeFormId: "form-ux-2", challengeAnswers: {} }), "core-1", request);
    expect(vi.mocked(createDomainApplication).mock.calls[0][0].data.challengeFormVersionId).toBe("fv-alt");
  });

  it("saves a PDF uploaded to a file question and refuses a key from elsewhere", async () => {
    const resume = { key: "resume", type: "file", required: true, data: { label: "Resume" } };
    setup();
    db.formVersion.findFirst.mockResolvedValue({ id: "fv-app-7", questions: [resume] });
    expect(
      await acceptAfterCycle(input({ answers: { resume: "uploads/drive-files/someone-else.pdf" } }), "core-1", request),
    ).toEqual({ ok: false, status: 400, error: `"Resume": a file didn't upload. Add it again.` });
    nothingWritten();

    const key = "uploads/applications/resume/7f3a-ada-park-resume.pdf";
    await acceptAfterCycle(input({ answers: { resume: key } }), "core-1", request);
    expect(tx.application.create.mock.calls[0][0].data.answers).toEqual({ resume: key });
  });

  it("skips the challenge on a cycle without challenges", async () => {
    setup({ cycle: { hasChallenges: false } });
    await acceptAfterCycle(input({ challengeAnswers: {} }), "core-1", request);
    expect(vi.mocked(createDomainApplication).mock.calls[0][0].data.challengeFormVersionId).toBeNull();
  });

  it("refuses when there is no Accepted email, before writing anything", async () => {
    setup({ email: null });
    expect(await acceptAfterCycle(input(), "core-1", request)).toEqual({
      ok: false,
      status: 409,
      error: "There's no Accepted email yet. Write one on the Setup tab before accepting anyone.",
    });
    nothingWritten();
  });

  it("refuses an Accepted email without the sign-in details", async () => {
    setup({ email: { subject: "Welcome", body: "You're in." } });
    const result = await acceptAfterCycle(input(), "core-1", request);
    expect(result).toMatchObject({ ok: false, status: 409 });
    nothingWritten();
  });

  it.each([
    ["a member", { daliMember: { id: "m-1" } }, null, "Ada is already a DALI member."],
    [
      "someone accepted elsewhere this cycle",
      {},
      existingApplication({
        domainApplications: [da({ domainId: "dom-fs", domain: { name: "FS", displayName: "Fullstack" }, decisions: [{ stage: "Released", type: "Accepted" }] })],
      }),
      "Ada was already accepted into Fullstack this cycle.",
    ],
    [
      "someone on this domain's waitlist",
      {},
      existingApplication({ domainApplications: [da({ decisions: [{ stage: "Released", type: "Waitlisted" }] })] }),
      "Ada is on the UI/UX Design waitlist. Accept them from Waitlists instead.",
    ],
  ])("refuses %s", async (_label, user, application, error) => {
    setup({ user: { id: "user-1", firstName: "Ada", lastName: "Park", daliMember: null, ...user }, application });
    expect(await acceptAfterCycle(input(), "core-1", request)).toEqual({ ok: false, status: 409, error });
    nothingWritten();
  });

  it("reuses a started application and checks answers against its pinned form version, not the latest", async () => {
    setup({
      user: { id: "user-1", firstName: "Ada", lastName: "Park", daliMember: null },
      application: existingApplication(),
    });
    const result = await acceptAfterCycle(input({ answers: { "study-old": "CS" } }), "core-1", request);
    expect(result).toMatchObject({ ok: true, applicationId: "app-existing", userCreated: false });
    expect(tx.user.create).not.toHaveBeenCalled();
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: "user-1" }, data: { dartmouthEmail: "ada.park.30@dartmouth.edu" } });
    expect(tx.application.create).not.toHaveBeenCalled();
    expect(tx.application.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "app-existing" },
        data: expect.objectContaining({ applicationFormVersionId: "fv-app-2", addedById: "core-1" }),
      }),
    );
  });

  it("updates an existing domain application in the domain instead of adding another", async () => {
    setup({
      user: { id: "user-1", firstName: "Ada", lastName: "Park", dartmouthEmail: "ada.park.30@dartmouth.edu", daliMember: null },
      application: existingApplication({ domainApplications: [da({ selected: false })] }),
    });
    await acceptAfterCycle(input({ answers: { "study-old": "CS" } }), "core-1", request);
    expect(createDomainApplication).not.toHaveBeenCalled();
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(updateDomainApplication).toHaveBeenCalledWith(
      expect.objectContaining({ id: "da-1", data: expect.objectContaining({ selected: true, challengeFormVersionId: "fv-ux-3" }) }),
      tx,
    );
    expect(tx.decision.create.mock.calls[0][0].data.domainApplicationId).toBe("da-1");
  });
});

describe("lookupApplicant", () => {
  it("returns nothing for a non-Dartmouth email without querying", async () => {
    setup();
    expect(await lookupApplicant("cycle-1", "ada@gmail.com")).toBeNull();
    expect(db.user.findFirst).not.toHaveBeenCalled();
  });

  it("returns a started application's answers and its pinned form", async () => {
    setup({
      user: { id: "user-1", firstName: "Ada", lastName: "Park", daliMember: null },
      application: existingApplication({
        domainApplications: [da({ answers: { link: "x" }, challengeFormVersion: { formId: "form-ux", questions: CHALLENGE } })],
      }),
    });
    const found = await lookupApplicant("cycle-1", "ada.park.30@dartmouth.edu");
    expect(found).toMatchObject({
      hasAccount: true,
      firstName: "Ada",
      answers: { "study-old": "CS" },
      domainAnswers: { "dom-ux": { answers: { link: "x" }, challengeFormId: "form-ux" } },
      general: { versionId: "fv-app-2" },
    });
    expect(found?.facts.application?.submitted).toBe(false);
  });

  it("reports no account for a new email", async () => {
    setup();
    expect(await lookupApplicant("cycle-1", "new.person.30@dartmouth.edu")).toMatchObject({
      hasAccount: false,
      facts: { isMember: false, application: null },
      general: null,
    });
  });
});
