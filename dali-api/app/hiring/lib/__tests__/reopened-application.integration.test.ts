import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("~/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/auth")>()),
  requireAuth: async () => ({ ok: true, user: { sub: session.userId, type: "dali", email: "me@example.edu" } }),
}));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: async () => null }));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/lib/outbound.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/outbound.server")>()),
  drainNow: vi.fn(async () => undefined),
}));
vi.mock("~/hiring/lib/interview-meet", () => ({ deprovisionInterviewMeet: vi.fn(async () => undefined) }));
vi.mock("~/hiring/lib/interview-emails", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/interview-emails")>()),
  sendInterviewCancelEmails: vi.fn(async () => undefined),
}));
vi.mock("~/hiring/lib/interview-notifications", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/interview-notifications")>()),
  notifyInterviewCancelled: vi.fn(async () => undefined),
}));
vi.mock("~/hiring/lib/confidentiality", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/confidentiality")>()),
  getCycleConfidentialityState: async () => ({ status: "signed", activeVersionId: "v", exempt: false }),
  requireApiSignedOrForbidden: async () => null,
  requirePageSignedOrRedirect: async () => null,
}));

import { prisma } from "~/lib/db.server";
import { invalidateActiveCycles } from "~/hiring/lib/cycles";
import { delibRounds, STANDARD_TIMELINE } from "~/hiring/lib/cycle-timeline";
import { domainApplicationStatusInclude, inferDomainApplicationStatus } from "~/hiring/lib/domain-application-status";
import { withdrawApplication } from "~/hiring/lib/application-status.server";
import { withdrawDomainApplication } from "~/hiring/lib/domain-withdraw.server";
import { runPortalApplyAction } from "~/hiring/lib/portal-apply-actions.server";
import { inReviewWhere, notWithdrawnWhere, unsubmittedWhere } from "~/hiring/lib/application-pipeline.server";
import { countDomainAddedRecipients } from "~/hiring/lib/domain-added-notice";
import { countAnnouncementRecipients } from "~/hiring/lib/hiring-event-notice";
import { domainApplicationBlindLabels } from "~/hiring/lib/anonymization.server";
import { loadNextReview } from "~/hiring/lib/next-review.server";
import { createForm } from "~/forms/lib/form-page.server";
import { loadPhaseStatusByDomain } from "~/hiring/lib/cycle-setup.server";
import { getCycleProgress } from "~/hiring/lib/cycle-phases.server";
import { loadPortalApply } from "~/hiring/lib/portal-apply.server";
import { handleInternalCyclePortalAction } from "~/hiring/lib/internal-cycle-portal.server";
import { updateReview } from "~/hiring/lib/reviews.server";
import { getMyWorkData } from "~/hiring/lib/my-work.server";
import { loadDomainLeadDashboard } from "~/hiring/lib/domain-lead-dashboard.server";
import { loader as delibsBoard } from "~/hiring/routes/domain-lead.delibs.$id";
import { action as autoAssign } from "~/hiring/routes/api.cycles.$cycleId.domains.$domainId.auto-assign";
import { action as setCycleStatus } from "~/hiring/routes/api.cycles.$cycleId.status";
import { loader as interviewsApi } from "~/hiring/routes/api.cycles.$cycleId.interviews";
import { action as scheduleInterview } from "~/hiring/routes/api.domain-applications.$id.schedule-interview";

let ids: {
  applicant: string;
  admin: string;
  reviewer: string;
  cycle: string;
  eng: string;
  design: string;
  application: string;
  engDa: string;
  designDa: string;
  delibs: string;
};

const url = "http://localhost/x";

async function setCycle(newStatus: "Open" | "UnderReview") {
  await prisma.applicationCycleStatusUpdate.create({
    data: { applicationCycleId: ids.cycle, newStatus, userId: ids.admin },
  });
  invalidateActiveCycles();
}

async function portal(intent: string, extra: Record<string, string> = {}) {
  session.userId = ids.applicant;
  const body = new FormData();
  body.set("intent", intent);
  body.set("applicationId", ids.application);
  for (const [k, v] of Object.entries(extra)) body.set(k, v);
  return runPortalApplyAction(new Request(url, { method: "POST", body }));
}

async function submit(domainIds = [ids.eng, ids.design], sending = domainIds) {
  const res = await portal("submit", {
    answers: "{}",
    domainAnswers: "[]",
    urlQuestions: "[]",
    selectedDomainIds: JSON.stringify(domainIds),
    submitDomainIds: JSON.stringify(sending),
  });
  expect(res).toBeInstanceOf(Response);
  expect((res as Response).status).toBe(302);
}

const withdraw = () =>
  withdrawApplication({ applicationId: ids.application, cycleId: ids.cycle, userId: ids.applicant });
const reopen = async () => expect(await portal("reopen")).toEqual({ reopened: true });

async function statusOf(id: string) {
  const da = await prisma.domainApplication.findUniqueOrThrow({
    where: { id },
    include: domainApplicationStatusInclude,
  });
  return inferDomainApplicationStatus(da, "UnderReview");
}

async function seenBy() {
  await setCycle("UnderReview");
  session.userId = ids.admin;
  const assigned = await (
    await autoAssign({
      request: new Request(url, { method: "POST" }),
      params: { cycleId: ids.cycle, domainId: ids.eng },
      context: {},
    } as never)
  ).json();
  const board: any = await delibsBoard({ request: new Request(url), params: { id: ids.delibs }, context: {} } as never);
  const lead: any = await loadDomainLeadDashboard({ request: new Request(url) });
  const work: any = await getMyWorkData(ids.reviewer, new Request(url));
  const engDashboard = lead.domainData.find((d: any) => d.assignment.domainId === ids.eng);
  return {
    autoAssigned: assigned.assigned,
    delibs: board.domainApplications.map((da: any) => da.id),
    leadApplications: engDashboard.apps.map((a: any) => a.id),
    leadDelibCount: engDashboard.delibRounds[0].count,
    myReviews: work.reviews.myReviews.map((r: any) => r.domainApplicationId),
    myDelibs: work.reviews.delibsApplications.map((da: any) => da.id),
    reviewsLeft: (
      await loadNextReview({ userId: ids.reviewer, cycleId: ids.cycle, applicationId: "other", domainIds: [ids.eng] })
    ).left,
    blinded: (await domainApplicationBlindLabels({ cycleId: ids.cycle, domainApplicationIds: [ids.engDa] })).size,
  };
}

const HIDDEN = {
  autoAssigned: 0,
  delibs: [],
  leadApplications: [],
  leadDelibCount: 0,
  myReviews: [],
  myDelibs: [],
  reviewsLeft: 0,
  blinded: 0,
};

const matching = async (where: Promise<object>) =>
  (await prisma.application.findMany({ where: await where, select: { id: true } })).map((a) => a.id);

beforeEach(async () => {
  const person = (firstName: string, extra: object = {}) =>
    prisma.user.create({ data: { firstName, lastName: "Person", dartmouthEmail: `${firstName}@example.edu`, ...extra } });
  const applicant = await person("Alma");
  const admin = await person("Adair");
  const reviewer = await person("Rhea");
  for (const user of [admin, reviewer]) await prisma.dALIMember.create({ data: { userId: user.id } });
  await prisma.adminMembership.create({ data: { userId: admin.id } });
  const eng = await prisma.domain.create({ data: { name: "Engineering", code: "eng", displayName: "Engineering" } });
  const design = await prisma.domain.create({ data: { name: "Design", code: "des", displayName: "Design" } });
  const now = Date.now();
  const term = await prisma.term.create({
    data: {
      code: "26F",
      year: 2026,
      season: "F",
      sortKey: 20264,
      startDate: new Date(now - 30 * 86_400_000),
      endDate: new Date(now + 30 * 86_400_000),
    },
  });
  await prisma.domainLeadAssignment.create({ data: { userId: admin.id, domainId: eng.id, termId: term.id } });
  const rubric = await prisma.rubric.create({ data: { name: "General" } });
  const rubricVersion = await prisma.rubricVersion.create({
    data: { rubricId: rubric.id, versionNumber: 1, criteria: [], createdById: admin.id },
  });
  const cycle = await prisma.applicationCycle.create({
    data: {
      name: "Fall hiring",
      termId: term.id,
      hasChallenges: false,
      anonymizeReview: true,
      generalRubricVersionId: rubricVersion.id,
      closeDate: new Date(now + 7 * 86_400_000),
      statusUpdates: { create: { newStatus: "Open", userId: admin.id } },
      domains: { create: [eng, design].map((d) => ({ domainId: d.id, isReady: true, reviewersPerApplication: 1 })) },
    },
  });
  await prisma.cycleReviewer.create({
    data: { userId: reviewer.id, applicationCycleId: cycle.id, domainId: eng.id },
  });
  const delibs = await prisma.delibsSession.create({
    data: {
      domainId: eng.id,
      applicationCycleId: cycle.id,
      roundId: delibRounds(STANDARD_TIMELINE)[0].id,
      openedById: admin.id,
    },
  });
  const application = await prisma.application.create({
    data: {
      userId: applicant.id,
      applicationCycleId: cycle.id,
      answers: {},
      statusUpdates: { create: { newStatus: "Draft", userId: applicant.id } },
    },
  });
  const da = (domainId: string) =>
    prisma.domainApplication.create({ data: { applicationId: application.id, domainId, answers: {} } });
  ids = {
    applicant: applicant.id,
    admin: admin.id,
    reviewer: reviewer.id,
    cycle: cycle.id,
    eng: eng.id,
    design: design.id,
    application: application.id,
    engDa: (await da(eng.id)).id,
    designDa: (await da(design.id)).id,
    delibs: delibs.id,
  };
  invalidateActiveCycles();
  await submit();
});

describe("who still sees an application", () => {
  it("withdrawn: nobody reviewing", async () => {
    await withdraw();
    expect(await seenBy()).toEqual(HIDDEN);
    expect(await statusOf(ids.engDa)).toBe("Withdrawn");
  });

  it("withdrawn and reopened, not sent again: nobody reviewing", async () => {
    await withdraw();
    await reopen();
    expect(await seenBy()).toEqual(HIDDEN);
    expect(await statusOf(ids.engDa)).toBe("ApplicationOpen");
  });

  it.each([1, 2])("withdrawn, reopened and sent again %i time(s): everyone reviewing, still blind", async (rounds) => {
    for (let i = 0; i < rounds; i++) {
      await withdraw();
      await reopen();
      await submit();
    }
    expect(await seenBy()).toEqual({
      autoAssigned: 1,
      delibs: [ids.engDa],
      leadApplications: [ids.application],
      leadDelibCount: 1,
      myReviews: [ids.engDa],
      myDelibs: [ids.engDa],
      reviewsLeft: 1,
      blinded: 1,
    });
    expect(await statusOf(ids.engDa)).toBe("Pending");
  });

  it("withdrawn again after coming back: nobody reviewing", async () => {
    await withdraw();
    await reopen();
    await submit();
    await withdraw();
    expect(await seenBy()).toEqual(HIDDEN);
  });
});

async function complete() {
  session.userId = ids.admin;
  return setCycleStatus({
    request: new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ newStatus: "Completed" }),
    }),
    params: { cycleId: ids.cycle },
    context: {},
  } as never);
}

async function bindForm() {
  const form = await createForm({
    name: "Application",
    createdById: ids.admin,
    versions: { create: { versionNumber: 1, questions: [], createdById: ids.admin } },
  });
  await prisma.applicationCycle.update({ where: { id: ids.cycle }, data: { applicationFormId: form.id } });
}

const closeEngineering = () =>
  prisma.domainApplicationCycle.update({
    where: { domainId_applicationCycleId: { domainId: ids.eng, applicationCycleId: ids.cycle } },
    data: { closeDate: new Date(Date.now() - 1000) },
  });

describe("a domain the applicant is no longer in", () => {
  const leave = () => withdrawDomainApplication({ domainApplicationId: ids.engDa, userId: ids.applicant });
  const queues = async () => ({
    left: (await loadNextReview({ userId: ids.reviewer, cycleId: ids.cycle, applicationId: "other", domainIds: [ids.eng] })).left,
    assigned: (await loadPhaseStatusByDomain(ids.cycle))[ids.eng]?.reviews.assigned ?? 0,
    done: (await getCycleProgress(ids.cycle)).done.reviews,
  });

  beforeEach(async () => {
    const reviewer = await prisma.cycleReviewer.findFirstOrThrow({ where: { applicationCycleId: ids.cycle } });
    await prisma.applicationReview.create({ data: { domainApplicationId: ids.engDa, cycleReviewerId: reviewer.id, scores: {} } });
    const design = await prisma.cycleReviewer.create({
      data: { userId: ids.admin, applicationCycleId: ids.cycle, domainId: ids.design },
    });
    await prisma.applicationReview.create({
      data: { domainApplicationId: ids.designDa, cycleReviewerId: design.id, scores: {}, submittedAt: new Date() },
    });
    expect(await queues()).toEqual({ left: 1, assigned: 1, done: false });
  });

  it.each<[string, () => Promise<unknown>]>([
    ["withdrawn alone", leave],
    ["left out of a second send", async () => {
      await withdraw();
      await reopen();
      await submit([ids.eng, ids.design], [ids.design]);
    }],
    ["removed", () => submit([ids.design])],
    ["closed by an acceptance", () =>
      prisma.domainApplication.update({ where: { id: ids.engDa }, data: { closureReason: "AcceptedElsewhere", closedAt: new Date() } })],
  ])("%s: no review is left to do", async (_, act) => {
    await act();
    expect(await queues()).toEqual({ left: 0, assigned: 0, done: true });
  });

  it("is off the board and the counts, and doesn't hold up completing the cycle", async () => {
    await leave();
    await prisma.decision.create({
      data: { domainApplicationId: ids.designDa, type: "Rejected", stage: "Released", madeById: ids.admin },
    });
    expect(await seenBy()).toMatchObject({ autoAssigned: 0, delibs: [], leadDelibCount: 0 });
    expect((await complete()).status).toBe(200);
  });
});

describe("a blind applicant with one domain closed and one still open", () => {
  it("keeps the same label through withdraw, reopen and submit", async () => {
    await closeEngineering();
    const labels = async () =>
      [...(await domainApplicationBlindLabels({ cycleId: ids.cycle, domainApplicationIds: [ids.engDa, ids.designDa] })).values()];
    const blind = ["Applicant 1", "Applicant 1"];
    expect(await labels()).toEqual(blind);
    await withdraw();
    expect(await labels()).toEqual(blind);
    await reopen();
    expect(await labels()).toEqual(blind);
    await submit([ids.eng, ids.design], [ids.design]);
    expect(await labels()).toEqual(blind);
  });
});

describe("coming back when every picked domain has closed", () => {
  it("puts what was sent back on the board", async () => {
    await submit([ids.eng]);
    await closeEngineering();
    await withdraw();
    await reopen();
    await submit([ids.eng], []);
    expect(await statusOf(ids.engDa)).toBe("Pending");
    expect(await seenBy()).toMatchObject({ delibs: [ids.engDa], leadDelibCount: 1 });
  });
});

describe("a picked domain that closed before it was sent", () => {
  it("doesn't freeze the form, and says so with each domain's own state", async () => {
    const form = async (): Promise<any> => {
      session.userId = ids.applicant;
      invalidateActiveCycles();
      return loadPortalApply(new Request(url), ids.cycle);
    };
    await bindForm();
    await closeEngineering();
    expect(await form()).toMatchObject({ generalFrozen: true, isReopened: false });
    await withdrawDomainApplication({ domainApplicationId: ids.designDa, userId: ids.applicant });
    const left = (await form()).draft.domainApplications.find((da: any) => da.id === ids.designDa);
    expect(left.closureReason).toBe("WithdrawnByApplicant");
    await withdraw();
    await reopen();
    await prisma.domainApplication.update({ where: { id: ids.engDa }, data: { submittedAt: null } });
    expect(await form()).toMatchObject({ generalFrozen: false, isReopened: true });
  });

  it("leaves the general answers open", async () => {
    await withdraw();
    await reopen();
    await closeEngineering();
    await prisma.domainApplication.update({ where: { id: ids.engDa }, data: { submittedAt: null } });
    expect(await portal("save-draft", { answers: JSON.stringify({ why: "x" }), domainAnswers: "[]" })).toEqual({ saved: true });
    expect((await prisma.application.findUniqueOrThrow({ where: { id: ids.application } })).answers).toEqual({ why: "x" });
  });
});

describe("an autosave that reaches a review after it was submitted", () => {
  it("leaves the submitted scores alone", async () => {
    const reviewer = await prisma.cycleReviewer.findFirstOrThrow({ where: { applicationCycleId: ids.cycle } });
    const review = await prisma.applicationReview.create({
      data: { domainApplicationId: ids.engDa, cycleReviewerId: reviewer.id, scores: { craft: 5 } },
    });
    const save = (craft: number) =>
      updateReview({
        review,
        cycleId: ids.cycle,
        reviewerUserId: ids.reviewer,
        data: { scores: { craft } },
        changed: { scores: { craft } },
        actorId: ids.reviewer,
      });
    expect((await save(4))?.scores).toEqual({ craft: 4 });
    await prisma.applicationReview.update({ where: { id: review.id }, data: { submittedAt: new Date() } });
    expect(await save(1)).toBeNull();
    expect((await prisma.applicationReview.findUniqueOrThrow({ where: { id: review.id } })).scores).toEqual({ craft: 4 });
  });
});

describe("a member cycle", () => {
  it("puts a sent application on the first board and holds Complete until it is decided", async () => {
    await prisma.applicationCycle.update({ where: { id: ids.cycle }, data: { applicants: "LabMembers" } });
    invalidateActiveCycles();
    await prisma.domainApplication.updateMany({ where: { applicationId: ids.application }, data: { submittedAt: null } });
    await prisma.applicationStatusUpdate.deleteMany({ where: { applicationId: ids.application, newStatus: "Submitted" } });
    await bindForm();
    await prisma.dALIMember.create({ data: { userId: ids.applicant } });
    session.userId = ids.applicant;
    const res = await handleInternalCyclePortalAction(
      new Request(url, { method: "POST", body: new URLSearchParams({ intent: "submit", answers: "{}" }) }),
      "LabMembers",
      ids.cycle,
    );
    expect(res).toEqual({ submitted: true });
    expect(await statusOf(ids.engDa)).toBe("Pending");
    expect(await seenBy()).toMatchObject({ autoAssigned: 1, delibs: [ids.engDa], leadDelibCount: 1, reviewsLeft: 1 });
    expect((await complete()).status).toBe(409);
  });
});

describe("a domain left out when the others were sent", () => {
  beforeEach(async () => {
    await withdraw();
    await reopen();
    await submit([ids.eng, ids.design], [ids.design]);
  });

  it("stays off the delibs boards and counts until it is sent", async () => {
    expect(await seenBy()).toMatchObject({ autoAssigned: 0, delibs: [], leadDelibCount: 0, myDelibs: [] });
    await setCycle("Open");
    await submit();
    expect(await seenBy()).toMatchObject({ autoAssigned: 1, delibs: [ids.engDa], leadDelibCount: 1, myDelibs: [ids.engDa] });
  });

  it("doesn't hold up completing the cycle, but an undecided sent domain does", async () => {
    await setCycle("UnderReview");
    const held = await complete();
    expect(held.status).toBe(409);
    expect(await held.json()).toMatchObject({ undecidedApplications: 1 });
    await prisma.decision.create({
      data: { domainApplicationId: ids.designDa, type: "Rejected", stage: "Released", madeById: ids.admin },
    });
    expect((await complete()).status).toBe(200);
  });
});

describe("the shared filters", () => {
  const scope = () => ({ applicationCycleId: ids.cycle });
  const state = async () => ({
    inReview: (await matching(inReviewWhere(scope()))).length,
    notWithdrawn: (await matching(notWithdrawnWhere(scope()))).length,
    unsubmitted: (await matching(unsubmittedWhere(scope()))).length,
    eventEmails: await countAnnouncementRecipients(ids.cycle),
    domainEmails: await countDomainAddedRecipients(ids.cycle),
  });

  it("follow the application through each step, and stay inside their scope", async () => {
    const emails = (n: number) => ({ eventEmails: n, domainEmails: n });
    expect(await state()).toEqual({ inReview: 1, notWithdrawn: 1, unsubmitted: 0, ...emails(1) });
    await withdraw();
    expect(await state()).toEqual({ inReview: 0, notWithdrawn: 0, unsubmitted: 0, ...emails(0) });
    await reopen();
    expect(await state()).toEqual({ inReview: 0, notWithdrawn: 1, unsubmitted: 1, ...emails(1) });
    await submit();
    expect(await state()).toEqual({ inReview: 1, notWithdrawn: 1, unsubmitted: 0, ...emails(1) });
    expect(await matching(inReviewWhere({ applicationCycleId: "another" }))).toEqual([]);
  });
});

describe("what an application brings back with it", () => {
  it("leaves out a domain the applicant didn't send again", async () => {
    await withdraw();
    await reopen();
    await submit([ids.eng, ids.design], [ids.design]);
    expect(await statusOf(ids.engDa)).toBe("ApplicationOpen");
    expect(await statusOf(ids.designDa)).toBe("Pending");
  });

  it("brings back a domain withdrawn on its own first", async () => {
    const leave = (domainApplicationId: string) => withdrawDomainApplication({ domainApplicationId, userId: ids.applicant });
    expect(await leave(ids.engDa)).toEqual({ ok: true, scope: "domain" });
    expect(await leave(ids.designDa)).toEqual({ ok: true, scope: "application" });
    await reopen();
    await submit();
    expect(await statusOf(ids.engDa)).toBe("Pending");
    expect(await leave(ids.engDa)).toEqual({ ok: true, scope: "domain" });
  });

  it("keeps a domain that has closed as it was sent", async () => {
    await withdraw();
    await prisma.domainApplicationCycle.update({
      where: { domainId_applicationCycleId: { domainId: ids.eng, applicationCycleId: ids.cycle } },
      data: { closeDate: new Date(Date.now() - 1000) },
    });
    await reopen();
    await submit([ids.eng, ids.design], [ids.design]);
    expect(await statusOf(ids.engDa)).toBe("Pending");
  });

  it("keeps a released decision, and a domain closed by an acceptance", async () => {
    await prisma.decision.create({
      data: { domainApplicationId: ids.engDa, type: "Rejected", stage: "Released", madeById: ids.admin },
    });
    await prisma.domainApplication.update({
      where: { id: ids.designDa },
      data: { closureReason: "AcceptedElsewhere", closedAt: new Date() },
    });
    await withdraw();
    await reopen();
    await submit();
    expect(await statusOf(ids.engDa)).toBe("Rejected");
    expect(await statusOf(ids.designDa)).toBe("AcceptedElsewhere");
  });
});

describe("an invited applicant who comes back", () => {
  const book = async () => {
    session.userId = ids.applicant;
    const res = await scheduleInterview({
      request: new Request(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ startTime: new Date(Date.now() + 86_400_000).toISOString() }),
      }),
      params: { id: ids.engDa },
      context: {},
    } as never);
    return (await res.json()).error as string;
  };
  const waitingToBook = async () => {
    session.userId = ids.admin;
    const res = await interviewsApi({ request: new Request(url), params: { cycleId: ids.cycle }, context: {} } as never);
    return (await res.json()).pending.map((p: any) => [p.id, p.withdrawn]);
  };
  const interview = () =>
    prisma.interview.create({
      data: {
        domainApplicationId: ids.engDa,
        applicationCycleId: ids.cycle,
        startTime: new Date(Date.now() + 86_400_000),
        endTime: new Date(Date.now() + 88_200_000),
      },
    });

  beforeEach(async () => {
    await prisma.decision.create({
      data: { domainApplicationId: ids.engDa, type: "InvitedToInterview", stage: "Released", interviewRoundId: "interviews", madeById: ids.admin },
    });
  });

  it("can book again once the application is sent, not before", async () => {
    await interview();
    await withdraw();
    expect(await waitingToBook()).toEqual([]);
    expect(await book()).toBe("You withdrew this application, so you can't book an interview.");
    await reopen();
    expect(await waitingToBook()).toEqual([]);
    expect(await book()).toBe("Submit your reopened application before you book an interview.");
    await submit();
    expect(await waitingToBook()).toEqual([[ids.engDa, false]]);
    expect(await statusOf(ids.engDa)).toBe("InvitedToInterview");
    expect(await book()).not.toMatch(/withdrew|cancelled|reopened/);
  });

  it("still needs a lead when they had cancelled the interview themselves", async () => {
    const row = await interview();
    await prisma.interview.update({ where: { id: row.id }, data: { status: "CancelledByApplicant" } });
    await new Promise((r) => setTimeout(r, 5));
    await withdraw();
    await reopen();
    await submit();
    expect(await waitingToBook()).toEqual([[ids.engDa, true]]);
    expect(await book()).toMatch(/You cancelled your interview/);
  });
});
