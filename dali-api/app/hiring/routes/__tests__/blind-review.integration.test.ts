import { beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("~/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/auth")>()),
  requireAuth: async () => ({ ok: true, user: { sub: session.userId, type: "dali", email: "me@example.edu" } }),
}));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: async () => null }));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/lib/s3.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/s3.server")>()),
  getDownloadUrl: async (key: string) => `https://files.example/${key}`,
  getObjectStream: vi.fn(async () => Readable.from([Buffer.from("resume")])),
}));
vi.mock("~/hiring/lib/confidentiality", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/confidentiality")>()),
  getCycleConfidentialityState: async () => ({ status: "signed", activeVersionId: "v", exempt: false }),
  requireApiSignedOrForbidden: vi.fn(async () => null),
  requirePageSignedOrRedirect: async () => null,
}));

import { prisma } from "~/lib/db.server";
import { recordRouteVisit } from "~/lib/user-pages.server";
import { getObjectStream } from "~/lib/s3.server";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { getUserRoles } from "~/lib/roles";
import { runSearch } from "~/lib/search.server";
import { findRegistryTool } from "~/mcp/registry";
import { getMyWorkData } from "~/hiring/lib/my-work.server";
import { action as saveReview, loader as reviewPage, meta as reviewMeta } from "~/hiring/routes/reviewer.application.$id";
import { loader as priorPage } from "~/hiring/routes/reviewer.application.$id.prior.$priorId";
import { loader as detailPage } from "~/hiring/routes/applications.$domainApplicationId";
import { loader as fullContext } from "~/hiring/routes/api.domain-applications.$id.full-context";
import { loader as reviewsApi } from "~/hiring/routes/api.domain-applications.$id.reviews";
import { loader as decisionsApi } from "~/hiring/routes/api.domain-applications.$id.decisions";
import { loader as interviewsApi } from "~/hiring/routes/api.cycles.$cycleId.interviews";
import { loader as answerLink } from "~/hiring/routes/api.applications.$id.answer.$source.$questionKey.$index.$name";

const GENERAL = [
  { key: "name", type: "text", required: true, data: { label: "First and Last Name" } },
  { key: "netid", type: "text", required: true, data: { label: "Dartmouth Net ID" } },
  { key: "email", type: "email", required: true, data: { label: "Email" } },
  { key: "year", type: "select", required: true, data: { label: "Graduation Year", options: ["2031", "2032"] } },
  { key: "why", type: "textarea", required: true, data: { label: "Why DALI?" } },
  { key: "resume", type: "file", required: true, data: { label: "Resume" } },
  { key: "linkedin", type: "text", required: false, data: { label: "LinkedIn" } },
];
const CHALLENGE = [
  { key: "repo", type: "github_url", required: true, data: { label: "Repository" } },
  { key: "approach", type: "textarea", required: true, data: { label: "Your approach" } },
];
const RESUME_KEY = "uploads/zmuda-owner/Quillon_Zmuda_Resume.pdf";
const generalAnswers = {
  name: "Quillon Zmuda",
  netid: "f00qz77",
  email: "quillon.zmuda.31@example.edu",
  year: "2031",
  why: "I'm Quillon and I want to build things. Write to me at quillon@zmuda.example. My work: https://quillonzmuda.example/work, quillon to friends.",
  resume: RESUME_KEY,
  linkedin: "linkedin.com/in/quillonz",
};
const challengeAnswers = {
  repo: "https://github.com/quillonz/challenge",
  approach: "Quillon Zmuda here: I started with the data model.",
};
const IDENTITY = /quillon|zmuda|f00qz77/i;

let ids: {
  applicantId: string;
  reviewerId: string;
  engId: string;
  adminId: string;
  outsiderId: string;
  cycleId: string;
  applicationId: string;
  daId: string;
  otherDaId: string;
  priorId: string;
  priorDaId: string;
};

async function member(firstName: string, lastName: string, n: number) {
  const user = await prisma.user.create({ data: { firstName, lastName, daliEmail: `staff${n}@example.edu` } });
  await prisma.dALIMember.create({ data: { userId: user.id } });
  return user;
}

async function formVersion(createdById: string, id: string, questions: object[]) {
  await prisma.page.create({
    data: { id, workspaceType: "Lab", title: "Application form", kind: "Form", createdById },
  });
  await prisma.form.create({ data: { id, name: "Application form", createdById } });
  return prisma.formVersion.create({ data: { formId: id, versionNumber: 1, createdById, questions } });
}

beforeEach(async () => {
  vi.mocked(recordRouteVisit).mockClear();
  const reviewer = await member("Rhea", "Viewer", 1);
  const admin = await member("Adair", "Min", 2);
  const outsider = await member("Otto", "Sider", 3);
  await prisma.adminMembership.create({ data: { userId: admin.id } });
  const applicant = await prisma.user.create({
    data: {
      firstName: "Quillon",
      lastName: "Zmuda",
      netId: "f00qz77",
      dartmouthEmail: "quillon.zmuda.31@example.edu",
      githubUsername: "quillonz",
      classYear: 2031,
      photoUrl: "uploads/quillon.png",
    },
  });
  const eng = await prisma.domain.create({ data: { name: "Engineering", code: "eng", displayName: "Engineering" } });
  const design = await prisma.domain.create({ data: { name: "Design", code: "des", displayName: "Design" } });
  const general = await formVersion(admin.id, "general-form", GENERAL);
  const challenge = await formVersion(admin.id, "challenge-form", CHALLENGE);

  const apply = async (name: string, status: "UnderReview" | "Completed", domainIds: string[]) => {
    const cycle = await prisma.applicationCycle.create({
      data: {
        name,
        anonymizeReview: true,
        statusUpdates: { create: { newStatus: status, userId: admin.id } },
      },
    });
    const application = await prisma.application.create({
      data: {
        userId: applicant.id,
        applicationCycleId: cycle.id,
        applicationFormVersionId: general.id,
        answers: generalAnswers,
        hiringNote: "Quillon asked for a late start",
        statusUpdates: { create: { newStatus: "Submitted", userId: applicant.id } },
      },
    });
    const das = [];
    for (const domainId of domainIds) {
      das.push(
        await prisma.domainApplication.create({
          data: {
            applicationId: application.id,
            domainId,
            challengeFormVersionId: challenge.id,
            answers: challengeAnswers,
            submittedAt: new Date("2026-10-01T12:00:00Z"),
          },
        }),
      );
    }
    return { cycle, application, das };
  };
  const prior = await apply("Spring hiring", "Completed", [eng.id]);
  const now = await apply("Fall hiring", "UnderReview", [eng.id, design.id]);

  const mine = await prisma.cycleReviewer.create({
    data: { userId: reviewer.id, applicationCycleId: now.cycle.id, domainId: eng.id },
  });
  const theirs = await prisma.cycleReviewer.create({
    data: { userId: admin.id, applicationCycleId: now.cycle.id, domainId: eng.id },
  });
  await prisma.applicationReview.create({
    data: { cycleReviewerId: mine.id, domainApplicationId: now.das[0].id },
  });
  await prisma.applicationReview.create({
    data: {
      cycleReviewerId: theirs.id,
      domainApplicationId: now.das[0].id,
      feedback: "Quillon writes clearly",
      submittedAt: new Date("2026-10-05T12:00:00Z"),
      submittedById: admin.id,
    },
  });
  await prisma.decision.create({
    data: {
      domainApplicationId: now.das[0].id,
      type: "Waitlisted",
      stage: "Released",
      madeById: admin.id,
      notes: "Hold for Zmuda's reply",
    },
  });
  await prisma.interview.create({
    data: {
      domainApplicationId: now.das[0].id,
      applicationCycleId: now.cycle.id,
      startTime: new Date("2026-11-01T14:00:00Z"),
      endTime: new Date("2026-11-01T14:30:00Z"),
    },
  });
  ids = {
    applicantId: applicant.id,
    reviewerId: reviewer.id,
    engId: eng.id,
    adminId: admin.id,
    outsiderId: outsider.id,
    cycleId: now.cycle.id,
    applicationId: now.application.id,
    daId: now.das[0].id,
    otherDaId: now.das[1].id,
    priorId: prior.application.id,
    priorDaId: prior.das[0].id,
  };
  session.userId = reviewer.id;
});

type Loader = (args: never) => Promise<unknown>;
const getApplication = (userId: string): Promise<any> =>
  findRegistryTool("get_application")!.run(
    { user: { id: userId }, scopes: ["mcp:read"], request: new Request("http://localhost/mcp") } as never,
    { domainApplicationId: ids.daId },
  );
async function load(loader: unknown, params: Record<string, string>, query = ""): Promise<any> {
  const res = await (loader as Loader)({
    request: new Request(`http://localhost/x${query}`),
    params,
    context: {},
  } as never);
  return res instanceof Response && res.headers.get("content-type")?.includes("json") ? res.json() : res;
}

function expectNoIdentity(payload: unknown) {
  const sent = JSON.stringify(payload);
  expect(sent).not.toBeUndefined();
  expect(sent).not.toMatch(IDENTITY);
  expect(sent).not.toContain(ids.applicantId);
}

describe("what a blind reviewer is sent", () => {
  it("has no identity on the review page, its title or the reviewer's recents", async () => {
    const data = await load(reviewPage, { id: ids.applicationId });
    expectNoIdentity(data);
    expect(data.application.answers).toMatchObject({
      name: "Hidden in blind review",
      netid: "Hidden in blind review",
      email: "Hidden in blind review",
      year: "Hidden in blind review",
      linkedin: "Hidden in blind review",
    });
    expect(data.application.answers.why).toMatch(/^I'm •{7} and I want to build things\./);
    expect(data.application.answers["why~links"]).toMatch(/\/answer\/general\/why\/0\/Link-1$/);
    expect(data.application.answers.resume).toMatch(/\/answer\/general\/resume\/0\/File-1\.pdf$/);
    expect(data.application.domainApplications).toHaveLength(1);
    expect(data.application.domainApplications[0].answers.repo).toMatch(/\/repo\/0\/GitHub-link$/);
    expect(data.application.domainApplications[0].answers.approach).toContain("I started with the data model.");
    expectNoIdentity(reviewMeta({ data } as never));
    expectNoIdentity(vi.mocked(recordRouteVisit).mock.calls.map((c) => c.slice(0, 3)));
  });

  it("counts the reviews left and names the next one the way its own page will", async () => {
    const second = await prisma.user.create({ data: { firstName: "Nadira", lastName: "Oyelaran" } });
    const application = await prisma.application.create({
      data: {
        userId: second.id,
        applicationCycleId: ids.cycleId,
        answers: {},
        statusUpdates: { create: { newStatus: "Submitted", userId: second.id } },
        domainApplications: { create: { domainId: ids.engId, answers: {}, submittedAt: new Date("2026-10-02T12:00:00Z") } },
      },
      include: { domainApplications: true },
    });
    const seat = await prisma.cycleReviewer.findFirstOrThrow({ where: { userId: ids.reviewerId, applicationCycleId: ids.cycleId } });
    const review = await prisma.applicationReview.create({
      data: { cycleReviewerId: seat.id, domainApplicationId: application.domainApplications[0].id },
    });
    const data = await load(reviewPage, { id: ids.applicationId });
    expect(data.upNext).toEqual({ left: 1, next: { applicationId: application.id, domainId: ids.engId, name: "Applicant 2", domainName: null } });
    expect(JSON.stringify(data)).not.toMatch(/Nadira|Oyelaran/);

    const other = await load(reviewPage, { id: application.id });
    expect(other.upNext.next).toMatchObject({ applicationId: ids.applicationId, name: "Applicant 1" });

    await prisma.applicationReview.update({ where: { id: review.id }, data: { submittedAt: new Date() } });
    expect((await load(reviewPage, { id: ids.applicationId })).upNext).toEqual({ left: 0, next: null });
  });

  it("has no identity on the applicant's earlier application", async () => {
    const data = await load(priorPage, { id: ids.applicationId, priorId: ids.priorId });
    expectNoIdentity(data);
    expect(data.application.answers.resume).toMatch(new RegExp(`File-1\\.pdf\\?prior=${ids.priorId}$`));
  });

  it("has no identity on the application page, including other people's reviews and notes", async () => {
    const data = await load(detailPage, { domainApplicationId: ids.daId });
    expectNoIdentity(data);
    expect(data.reviews[0].feedback).toBe("••••••• writes clearly");
    expect(data.hiringNote).toBe("••••••• asked for a late start");
  });

  it("has no identity in the panel, review, decision and interview APIs", async () => {
    const context = await load(fullContext, { id: ids.daId });
    expectNoIdentity(context);
    const reviews = await load(reviewsApi, { id: ids.daId });
    expectNoIdentity(reviews);
    expect(JSON.stringify(reviews)).toContain("writes clearly");
    const decisions = await load(decisionsApi, { id: ids.daId });
    expectNoIdentity(decisions);
    expect(decisions[0].notes).toBe("Hold for •••••'s reply");
    const interviews = await load(interviewsApi, { cycleId: ids.cycleId });
    expect(interviews.interviews).toHaveLength(1);
    expectNoIdentity(interviews);
  });

  it("has no identity in the review queue", async () => {
    const work = await getMyWorkData(ids.reviewerId, new Request("http://localhost/hiring"));
    expect(work.reviews?.myReviews).toHaveLength(1);
    expectNoIdentity(work);
  });

  it("has no identity from the get_application tool", async () => {
    const result = await getApplication(ids.reviewerId);
    expectNoIdentity(result);
    expect(result.application.answers.resume).toMatch(/^https?:\/\/.+File-1\.pdf$/);
  });

  it("does not find the application by the applicant's name", async () => {
    const find = async (userId: string) =>
      (await runSearch({ userId, roles: await getUserRoles(userId), q: "Quillon" })).filter((r) => r.type === "application");
    expect(await find(ids.reviewerId)).toEqual([]);
    expect(await find(ids.adminId)).not.toEqual([]);
  });
});

describe("people who are not reviewing blind", () => {
  it("still sends a lead every answer, file and note", async () => {
    session.userId = ids.adminId;
    const data = await load(detailPage, { domainApplicationId: ids.daId });
    expect(data.application.answers.name).toBe("Quillon Zmuda");
    expect(data.application.answers.resume).toContain("Quillon_Zmuda_Resume.pdf");
    expect(data.application.domainApplications[0].answers.repo).toBe(challengeAnswers.repo);
    expect(data.reviews.map((r: { feedback: string }) => r.feedback)).toContain("Quillon writes clearly");
    const tool = await getApplication(ids.adminId);
    expect(tool.application.answers).toEqual(generalAnswers);
  });

  it("sends a reviewer everything when the cycle isn't blind", async () => {
    await prisma.applicationCycle.update({ where: { id: ids.cycleId }, data: { anonymizeReview: false } });
    const data = await load(reviewPage, { id: ids.applicationId });
    expect(data.application.user.firstName).toBe("Quillon");
    expect(data.application.answers.name).toBe("Quillon Zmuda");
    expect(data.application.domainApplications[0].answers).toEqual(challengeAnswers);
  });
});

describe("opening a file or link from blind review", () => {
  const open = (over: Record<string, string> = {}, query = "") =>
    load(
      answerLink,
      { id: ids.applicationId, source: "general", questionKey: "resume", index: "0", name: "File-1.pdf", ...over },
      query,
    ) as Promise<Response>;

  it("streams the file under a neutral name", async () => {
    const res = await open();
    expect(res.status).toBe(200);
    expect(vi.mocked(getObjectStream)).toHaveBeenCalledWith(RESUME_KEY);
    expect(res.headers.get("content-disposition")).toBe('inline; filename="File-1.pdf"');
    expect(JSON.stringify([...res.headers])).not.toMatch(IDENTITY);
    expect(await res.text()).toBe("resume");
  });

  it("opens nothing until the reviewer has signed the confidentiality agreement", async () => {
    vi.mocked(requireApiSignedOrForbidden).mockResolvedValueOnce(Response.json({ error: "Sign first" }, { status: 403 }));
    expect(await open()).toEqual({ error: "Sign first" });
  });

  it("sends the reviewer on to a link", async () => {
    const res = await open({ source: `domain~${ids.daId}`, questionKey: "repo" });
    expect([res.status, res.headers.get("location")]).toEqual([302, challengeAnswers.repo]);
  });

  it("sends the reviewer on to a link that sits inside a written answer", async () => {
    const res = await open({ questionKey: "why", name: "Link-1" });
    expect([res.status, res.headers.get("location")]).toEqual([302, "https://quillonzmuda.example/work"]);
    expect((await open({ questionKey: "why", index: "1", name: "Link-2" })).status).toBe(404);
  });

  it("opens a file from the applicant's earlier application, but not one from someone else's", async () => {
    expect((await open({}, `?prior=${ids.priorId}`)).status).toBe(200);
    const other = await prisma.user.create({ data: { firstName: "Someone", lastName: "Else" } });
    await prisma.application.update({ where: { id: ids.priorId }, data: { userId: other.id } });
    expect((await open({}, `?prior=${ids.priorId}`)).status).toBe(404);
  });

  it("refuses an answer that isn't a file or link, a domain the reviewer doesn't cover, and people outside the cycle", async () => {
    expect((await open({ questionKey: "name" })).status).toBe(404);
    expect((await open({ source: `domain~${ids.otherDaId}`, questionKey: "repo" })).status).toBe(404);
    expect((await open({ source: `domain~${ids.otherDaId}`, questionKey: "repo" }, `?prior=${ids.applicationId}`)).status).toBe(404);
    session.userId = ids.outsiderId;
    expect((await open()).status).toBe(404);
  });
});

describe("what a reviewer of one domain is not sent", () => {
  const PREP = "Ask Quillon about the gap year";

  beforeEach(async () => {
    await prisma.applicationCycle.update({ where: { id: ids.cycleId }, data: { anonymizeReview: false } });
    await prisma.domainApplication.updateMany({ data: { interviewPrepNote: PREP } });
  });

  it("leaves another domain's interviews out, and answers and notes off their own", async () => {
    await prisma.interview.updateMany({ data: { recommendation: "Hire", recommendationNotes: "Strong on systems" } });
    await prisma.interview.create({
      data: {
        domainApplicationId: ids.otherDaId,
        applicationCycleId: ids.cycleId,
        startTime: new Date("2026-11-02T14:00:00Z"),
        endTime: new Date("2026-11-02T14:30:00Z"),
      },
    });
    const mine = await load(interviewsApi, { cycleId: ids.cycleId });
    expect(mine.interviews.map((i: any) => i.domainApplication.id)).toEqual([ids.daId]);
    expect(JSON.stringify(mine)).not.toMatch(/data model|gap year|late start|Strong on systems|"answers"/);

    session.userId = ids.adminId;
    expect((await load(interviewsApi, { cycleId: ids.cycleId })).interviews).toHaveLength(2);
  });

  it("lists an interview they are assigned to in a domain they don't review", async () => {
    const seat = await prisma.cycleInterviewer.create({
      data: { userId: ids.reviewerId, applicationCycleId: ids.cycleId, domainId: ids.engId },
    });
    const other = await prisma.interview.create({
      data: {
        domainApplicationId: ids.otherDaId,
        applicationCycleId: ids.cycleId,
        startTime: new Date("2026-11-02T14:00:00Z"),
        endTime: new Date("2026-11-02T14:30:00Z"),
        assignments: { create: { cycleInterviewerId: seat.id, role: "CrossDomain" } },
      },
    });
    const mine = await load(interviewsApi, { cycleId: ids.cycleId });
    expect(mine.interviews.map((i: any) => i.id)).toContain(other.id);
  });

  it("lists invites still to be booked only for their domain", async () => {
    await prisma.interview.deleteMany();
    await prisma.decision.deleteMany();
    for (const id of [ids.daId, ids.otherDaId]) {
      await prisma.decision.create({
        data: { domainApplicationId: id, type: "InvitedToInterview", stage: "Released", interviewRoundId: "interviews", madeById: ids.adminId },
      });
    }
    expect((await load(interviewsApi, { cycleId: ids.cycleId })).pending.map((p: any) => p.id)).toEqual([ids.daId]);
    session.userId = ids.adminId;
    expect((await load(interviewsApi, { cycleId: ids.cycleId })).pending).toHaveLength(2);
  });

  it("keeps the leads-only prep note off the review page, the prior application and My work", async () => {
    const sent = [
      await load(reviewPage, { id: ids.applicationId }),
      await load(priorPage, { id: ids.applicationId, priorId: ids.priorId }),
      await getMyWorkData(ids.reviewerId, new Request("http://localhost/hiring")),
    ];
    expect(JSON.stringify(sent)).toContain("Quillon");
    expect(JSON.stringify(sent)).not.toContain("gap year");
  });

  it("refuses another domain's reviews and decisions, and keeps drafts on their own from them", async () => {
    await prisma.decision.create({
      data: { domainApplicationId: ids.daId, type: "Rejected", stage: "Draft", madeById: ids.adminId, notes: "Draft no" },
    });
    await prisma.applicationReview.updateMany({ data: { submittedAt: null } });
    expect((await load(reviewsApi, { id: ids.otherDaId })).error).toBe("Forbidden");
    expect((await load(decisionsApi, { id: ids.otherDaId })).error).toBeTruthy();
    const reviews = await load(reviewsApi, { id: ids.daId });
    expect(reviews.map((r: any) => r.cycleReviewer.userId)).toEqual([ids.reviewerId]);
    const decisions = await load(decisionsApi, { id: ids.daId });
    expect(decisions.map((d: any) => d.stage)).toEqual(["Released"]);

    session.userId = ids.adminId;
    expect(await load(reviewsApi, { id: ids.daId })).toHaveLength(2);
    expect(await load(decisionsApi, { id: ids.daId })).toHaveLength(2);
  });

  it("hides a prior application's domain that was never sent", async () => {
    const design = await prisma.domainApplication.findUniqueOrThrow({ where: { id: ids.otherDaId }, select: { domainId: true } });
    await prisma.domainApplication.create({
      data: { applicationId: ids.priorId, domainId: design.domainId, answers: { secret: "half written" } },
    });
    const data = await load(priorPage, { id: ids.applicationId, priorId: ids.priorId });
    expect(data.application.domainApplications.map((d: any) => d.id)).toEqual([ids.priorDaId]);
  });
});

describe("a domain that left review", () => {
  it.each([
    ["was taken out", { selected: false }],
    ["was left out when the application was sent again", { submittedAt: null }],
    ["was withdrawn", { closureReason: "WithdrawnByApplicant" as const, closedAt: new Date() }],
    ["closed when they accepted another", { closureReason: "AcceptedElsewhere" as const, closedAt: new Date() }],
  ])("leaves the review queue and page when it %s", async (_how, data) => {
    const queue = async () => (await getMyWorkData(ids.reviewerId, new Request("http://localhost/hiring"))).reviews?.myReviews;
    expect(await queue()).toHaveLength(1);
    await prisma.domainApplication.update({ where: { id: ids.daId }, data });
    expect(await queue()).toEqual([]);
    expect(await load(reviewPage, { id: ids.applicationId })).toMatchObject({
      domainClosed: true,
      existingReview: null,
      application: { domainApplications: [] },
    });
  });
});

describe("autosave against a review being submitted", () => {
  const save = (scores: object) => {
    const body = new FormData();
    body.set("intent", "save-review");
    body.set("scores", JSON.stringify(scores));
    body.set("overallRecommendation", "No Hire");
    return saveReview({
      request: new Request("http://localhost/x", { method: "POST", body }),
      params: { id: ids.applicationId },
      context: {},
    } as never);
  };
  const mine = () => prisma.applicationReview.findFirstOrThrow({ where: { cycleReviewer: { userId: ids.reviewerId } } });

  it("saves while the review is open and refuses once it is submitted", async () => {
    expect(await save({ craft: 3 })).toEqual({ saved: true });
    await prisma.applicationReview.update({ where: { id: (await mine()).id }, data: { submittedAt: new Date() } });
    expect(await save({ craft: 1 })).toEqual({ saved: false, submitted: true });
    expect((await mine()).scores).toEqual({ craft: 3 });
  });

  it("keeps the submitted scores when Submit lands between the check and the write", async () => {
    const { id } = await mine();
    const find = vi.spyOn(prisma.applicationCycle, "findUnique").mockImplementationOnce((async () => {
      await prisma.applicationReview.update({ where: { id }, data: { submittedAt: new Date(), scores: { craft: 5 } } });
      return null;
    }) as never);
    expect(await save({ craft: 1 })).toEqual({ saved: false, submitted: true });
    expect(find).toHaveBeenCalled();
    find.mockRestore();
    expect((await mine()).scores).toEqual({ craft: 5 });
  });
});
