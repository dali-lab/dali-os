import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("~/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/auth")>()),
  requireAuth: async () => ({ ok: true, user: { sub: session.userId, type: "dali", email: "me@example.edu" } }),
}));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: async () => null }));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/hiring/lib/confidentiality", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/confidentiality")>()),
  requirePageSignedOrRedirect: async () => null,
}));

import { prisma } from "~/lib/db.server";
import { recordRouteVisit } from "~/lib/user-pages.server";
import { action, loader } from "~/hiring/routes/reviewer.application.$id";
import { loader as priorPage } from "~/hiring/routes/reviewer.application.$id.prior.$priorId";

type Name = "eng" | "design" | "video";
let domain: Record<Name, string>;
let da: Record<Name, string>;
let seat: { eng: string; design: string };
let cycleId: string;
let applicationId: string;
let applicantId: string;
let adminId: string;

const PATH = () => `/hiring/reviewer/application/${applicationId}`;

const open = (query = "", id = applicationId): Promise<any> =>
  loader({ request: new Request(`http://localhost${PATH()}${query}`), params: { id }, context: {} } as never) as never;

const openDomain = (name: Name) => open(`?domain=${domain[name]}`);

function save(name: Name | null, scores: object) {
  const body = new FormData();
  body.set("intent", "save-review");
  if (name) body.set("domain", domain[name]);
  body.set("scores", JSON.stringify(scores));
  body.set("overallRecommendation", "Hire");
  return action({
    request: new Request(`http://localhost${PATH()}`, { method: "POST", body }),
    params: { id: applicationId },
    context: {},
  } as never);
}

const assign = (name: "eng" | "design", submittedAt: Date | null = null) =>
  prisma.applicationReview.create({
    data: { cycleReviewerId: seat[name], domainApplicationId: da[name], submittedAt },
  });

async function application(userId: string, cycle: string) {
  const app = await prisma.application.create({
    data: {
      userId,
      applicationCycleId: cycle,
      answers: {},
      statusUpdates: { create: { newStatus: "Submitted", userId } },
      domainApplications: {
        create: (["design", "eng", "video"] as const).map((name) => ({
          domainId: domain[name],
          answers: { note: `${name} answer` },
          submittedAt: new Date("2026-10-01T12:00:00Z"),
        })),
      },
    },
    include: { domainApplications: true },
  });
  const byDomain = (name: Name) => app.domainApplications.find((d) => d.domainId === domain[name])!.id;
  return { id: app.id, da: { eng: byDomain("eng"), design: byDomain("design"), video: byDomain("video") } };
}

beforeEach(async () => {
  vi.mocked(recordRouteVisit).mockClear();
  const user = (firstName: string, lastName: string) => prisma.user.create({ data: { firstName, lastName } });
  const reviewer = await user("Rhea", "Viewer");
  const admin = await user("Adair", "Min");
  await prisma.dALIMember.createMany({ data: [{ userId: reviewer.id }, { userId: admin.id }] });
  applicantId = (await user("Quillon", "Zmuda")).id;
  adminId = admin.id;
  const makeDomain = async (name: string, code: string) => (await prisma.domain.create({ data: { name, code, displayName: name } })).id;
  domain = {
    eng: await makeDomain("Engineering", "eng"),
    design: await makeDomain("Design", "des"),
    video: await makeDomain("Video", "vid"),
  };
  cycleId = (
    await prisma.applicationCycle.create({
      data: { name: "Fall hiring", anonymizeReview: false, statusUpdates: { create: { newStatus: "UnderReview", userId: admin.id } } },
    })
  ).id;
  const makeSeat = async (domainId: string) =>
    (await prisma.cycleReviewer.create({ data: { userId: reviewer.id, applicationCycleId: cycleId, domainId } })).id;
  seat = { eng: await makeSeat(domain.eng), design: await makeSeat(domain.design) };
  const app = await application(applicantId, cycleId);
  applicationId = app.id;
  da = app.da;
  session.userId = reviewer.id;
});

describe("someone who reviews one application in two domains", () => {
  it("gets each domain's own review, answers and address", async () => {
    const reviews = { eng: await assign("eng"), design: await assign("design") };
    for (const name of ["eng", "design"] as const) {
      const page = await openDomain(name);
      expect(page.existingReview.id).toBe(reviews[name].id);
      expect(page.domainId).toBe(domain[name]);
      expect(page.application.domainApplications.map((d: any) => d.id)).toEqual([da[name]]);
      expect(JSON.stringify(page)).not.toContain(`${name === "eng" ? "design" : "eng"} answer`);
      expect(vi.mocked(recordRouteVisit).mock.lastCall?.[1]).toBe(`${PATH()}?domain=${domain[name]}`);
    }
  });

  it("opens a second review instead of returning the first when only one exists", async () => {
    const eng = await assign("eng");
    const page = await openDomain("design");
    expect(page.existingReview.id).not.toBe(eng.id);
    expect(page.existingReview).toMatchObject({ cycleReviewerId: seat.design, domainApplicationId: da.design });
  });

  it("saves to the domain that was scored, even when the other is submitted", async () => {
    const eng = await assign("eng", new Date());
    const design = await assign("design");
    expect(await save("design", { craft: 3 })).toEqual({ saved: true });
    expect(await save("eng", { craft: 1 })).toEqual({ saved: false, submitted: true });
    const scores = async (id: string) => (await prisma.applicationReview.findUniqueOrThrow({ where: { id } })).scores;
    expect(await scores(design.id)).toEqual({ craft: 3 });
    expect(await scores(eng.id)).not.toEqual({ craft: 1 });
  });

  it("refuses a save that doesn't say which of the two it is for", async () => {
    await assign("eng");
    await assign("design");
    expect(await save(null, { craft: 3 })).toEqual({ saved: false });
  });

  it("offers the other domain next, before anyone else, until it is submitted", async () => {
    const eng = await assign("eng");
    const second = await application((await prisma.user.create({ data: { firstName: "Nadira", lastName: "Oyelaran" } })).id, cycleId);
    const other = await prisma.applicationReview.create({ data: { cycleReviewerId: seat.eng, domainApplicationId: second.da.eng } });
    const design = await assign("design");
    expect((await openDomain("eng")).upNext).toEqual({
      left: 2,
      next: { applicationId, domainId: domain.design, name: "Quillon Zmuda", domainName: "Design" },
    });
    expect((await openDomain("design")).upNext.next).toMatchObject({ applicationId, domainId: domain.eng });

    await prisma.applicationReview.update({ where: { id: other.id }, data: { submittedAt: new Date() } });
    await prisma.applicationReview.update({ where: { id: eng.id }, data: { submittedAt: new Date() } });
    expect((await openDomain("eng")).upNext.left).toBe(1);
    await prisma.applicationReview.update({ where: { id: design.id }, data: { submittedAt: new Date() } });
    expect((await openDomain("eng")).upNext).toEqual({ left: 0, next: null });
  });
});

describe("a link that names no domain", () => {
  const sentTo = async (query = "") => {
    const res = (await open(query)) as Response;
    expect(res.status).toBe(302);
    return res.headers.get("location");
  };

  it("goes to the first review that isn't submitted, and to the first when all are", async () => {
    expect(await sentTo("?view=review")).toBe(`${PATH()}?view=review&domain=${domain.design}`);
    const design = await assign("design", new Date());
    expect(await sentTo()).toBe(`${PATH()}?domain=${domain.eng}`);
    await assign("eng", new Date());
    expect(await sentTo()).toBe(`${PATH()}?domain=${domain.design}`);
    await prisma.applicationReview.update({ where: { id: design.id }, data: { submittedAt: null } });
    expect(await sentTo()).toBe(`${PATH()}?domain=${domain.design}`);
  });

  it("opens the only review there is, and still saves to it", async () => {
    await prisma.domainApplication.update({ where: { id: da.design }, data: { closureReason: "WithdrawnByApplicant" } });
    const eng = await assign("eng");
    expect(await open()).toMatchObject({ domainId: domain.eng, existingReview: { id: eng.id } });
    expect(await save(null, { craft: 2 })).toEqual({ saved: true });
  });
});

describe("a domain the reviewer can't review", () => {
  it("shows and opens nothing for a domain they aren't on", async () => {
    await assign("eng");
    const page = await openDomain("video");
    expect(page).toMatchObject({ domainId: null, existingReview: null, domainClosed: false, application: { domainApplications: [] } });
    expect(JSON.stringify(page)).not.toMatch(/(video|eng|design) answer/);
    expect(await save("video", { craft: 3 })).toEqual({ saved: false });
    expect(await prisma.applicationReview.count()).toBe(1);
  });

  it("says a closed domain is closed rather than showing the open one", async () => {
    await assign("eng");
    await assign("design");
    await prisma.domainApplication.update({ where: { id: da.design }, data: { closureReason: "WithdrawnByApplicant" } });
    expect(await openDomain("design")).toMatchObject({ domainClosed: true, existingReview: null });
    expect(await save("design", { craft: 3 })).toEqual({ saved: false });
    expect(await openDomain("eng")).toMatchObject({ domainClosed: false, domainId: domain.eng });
  });
});

describe("blind review lifted in one of the two domains", () => {
  it("keeps the applicant unnamed on both reviews, the next link and earlier applications", async () => {
    await prisma.applicationCycle.update({ where: { id: cycleId }, data: { anonymizeReview: true } });
    await prisma.decision.create({
      data: { domainApplicationId: da.eng, type: "InvitedToInterview", stage: "Released", madeById: adminId },
    });
    const earlier = await prisma.applicationCycle.create({
      data: { name: "Spring hiring", statusUpdates: { create: { newStatus: "Completed", userId: adminId } } },
    });
    const prior = await application(applicantId, earlier.id);
    await assign("eng");
    await assign("design");
    const sent = [];
    for (const name of ["design", "eng"] as const) {
      const page = await openDomain(name);
      expect(page.upNext.next).toMatchObject({ applicationId, name: "Applicant 1" });
      sent.push(
        page,
        await priorPage({
          request: new Request(`http://localhost${PATH()}/prior/${prior.id}?domain=${domain[name]}`),
          params: { id: applicationId, priorId: prior.id },
          context: {},
        } as never),
      );
    }
    expect(JSON.stringify(sent)).not.toMatch(/quillon|zmuda/i);
    expect(JSON.stringify(sent)).not.toContain(applicantId);

    await prisma.applicationReview.deleteMany({ where: { cycleReviewerId: seat.design } });
    await prisma.cycleReviewer.delete({ where: { id: seat.design } });
    expect((await openDomain("eng")).application.user.firstName).toBe("Quillon");
  });
});
