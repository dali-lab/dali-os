import { beforeEach, describe, expect, it, vi } from "vitest";
import { mod } from "~/journeys/lib/__tests__/fixtures";

const db = vi.hoisted(() => ({
  onboardingJourney: { findFirst: vi.fn(), findUnique: vi.fn() },
  onboardingJourneyProgress: { upsert: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
  educationApplication: { findUnique: vi.fn(), count: vi.fn() },
  educationOffering: { findUnique: vi.fn() },
  instructorAssignment: { findFirst: vi.fn() },
  $transaction: vi.fn(),
}));
const auth = vi.hoisted(() => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn(), forbidden: () => new Response("forbidden", { status: 403 }) }));
const roles = vi.hoisted(() => ({ getUserRoles: vi.fn(), isCore: vi.fn(), isInstructor: vi.fn(), leadDomainIds: vi.fn() }));
const flags = vi.hoisted(() => ({ isFeatureEnabled: vi.fn() }));
const studio = vi.hoisted(() => ({
  loadMySubmission: vi.fn(),
  labApproved: vi.fn(),
  saveMyWork: vi.fn(),
  submitMyWork: vi.fn(),
  resetMyWork: vi.fn(),
}));

vi.mock("~/lib/db.server", async () => {
  const { Prisma } = await import("~/lib/__mocks__/db.server");
  return { prisma: db, Prisma };
});
vi.mock("~/lib/auth", () => auth);
vi.mock("~/lib/roles", () => roles);
vi.mock("~/lib/feature-flags.server", () => flags);
vi.mock("~/lib/login-next", () => ({
  redirectToLogin: () => new Response(null, { status: 302, headers: { Location: "/login" } }),
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/journeys/lib/journey-decks.server", () => ({ copyJourneyDecks: vi.fn(), withLiveDecks: vi.fn() }));
vi.mock("~/journeys/lib/studio.server", () => studio);
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));

import { loadPortalJourney, loadPortalJourneyModule, portalProgressAction } from "../portal-journey.server";

const live = { title: "Course journey", description: "", modules: [mod("a"), mod("b", ["a"])] };
const journeyRow = (extra: Record<string, unknown> = {}) => ({
  id: "j1",
  published: live,
  publicizedAt: null,
  offering: { id: "off1" },
  collaborators: [],
  progress: [],
  createdBy: null,
  ...extra,
});

const get = (path = "/portal/education/off1/journey") => new Request(`http://os.test${path}`);
const post = (fields: Record<string, string | string[]>, offeringId = "off1") => {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) body.append(k, x);
  return portalProgressAction(
    new Request(`http://os.test/portal/education/${offeringId}/journey`, { method: "POST", body }),
    offeringId,
  );
};

function applicationStatus(status: string | null) {
  db.educationApplication.findUnique.mockResolvedValue(status ? { id: "app1", status } : null);
  db.educationApplication.count.mockResolvedValue(status === "Approved" ? 1 : 0);
}

async function thrown(p: Promise<unknown>): Promise<Response> {
  const e = await p.then(
    () => {
      throw new Error("expected a thrown response");
    },
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(Response);
  return e as Response;
}

beforeEach(() => {
  vi.resetAllMocks();
  auth.requireAuth.mockResolvedValue({ ok: true, user: { sub: "stu", type: "dartmouth" } });
  auth.isLabMemberSession.mockResolvedValue(false);
  roles.getUserRoles.mockResolvedValue({ isLabMember: false, isCore: false, isInstructor: false });
  roles.isCore.mockResolvedValue(false);
  flags.isFeatureEnabled.mockResolvedValue(true);
  db.instructorAssignment.findFirst.mockResolvedValue(null);
  db.educationOffering.findUnique.mockResolvedValue({ id: "off1", title: "Intro to design", journey: { id: "j1", domainId: "dom-1" } });
  db.onboardingJourney.findFirst.mockResolvedValue(journeyRow());
  db.onboardingJourney.findUnique.mockResolvedValue({ published: live, progress: [] });
  db.onboardingJourneyProgress.createMany.mockResolvedValue({ count: 1 });
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  applicationStatus("Approved");
});

describe("portal journey access", () => {
  it("opens the offering's journey to an approved student", async () => {
    const found = await loadPortalJourney(get(), "off1");
    expect(found.journey.title).toBe("Course journey");
    expect(found.offering).toEqual({ id: "off1", title: "Intro to design" });
    expect(found.preview).toBe(false);
    expect(db.onboardingJourney.findFirst.mock.calls[0][0].where).toEqual({ id: "j1", domainId: "dom-1" });
    expect(found).not.toHaveProperty("viewer");
  });

  it.each([null, "Submitted", "Waitlisted", "Withdrawn", "Rejected"])(
    "sends a student whose application is %s back to the offering",
    async (status) => {
      applicationStatus(status);
      const res = await thrown(loadPortalJourney(get(), "off1"));
      expect(res.headers.get("Location")).toBe("/portal/education/off1");
      expect(db.onboardingJourney.findFirst).not.toHaveBeenCalled();
    },
  );

  it("checks enrollment against the offering in the URL, not another one", async () => {
    db.educationApplication.findUnique.mockImplementation(
      async ({ where }: { where: { applicantUserId_offeringId: { offeringId: string } } }) =>
        where.applicantUserId_offeringId.offeringId === "off1" ? { id: "app1", status: "Approved" } : null,
    );
    const res = await thrown(loadPortalJourney(get("/portal/education/off2/journey"), "off2"));
    expect(res.headers.get("Location")).toBe("/portal/education/off2");
    expect(db.onboardingJourney.findFirst).not.toHaveBeenCalled();
  });

  it("only loads the journey paired with the offering", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ id: "off1", title: "Intro", journey: null });
    const res = await thrown(loadPortalJourney(get(), "off1"));
    expect(res.headers.get("Location")).toBe("/portal/education/off1/hub");
  });

  it("refuses a journey whose offering pairing doesn't cover the student", async () => {
    db.onboardingJourney.findFirst.mockResolvedValue(journeyRow({ offering: { id: "off9" } }));
    db.educationApplication.count.mockResolvedValue(0);
    const res = await thrown(loadPortalJourney(get(), "off1"));
    expect(res.headers.get("Location")).toBe("/portal/education/off1/hub");
  });

  it("is off when the journeys flag is off for the student", async () => {
    flags.isFeatureEnabled.mockResolvedValue(false);
    const res = await thrown(loadPortalJourney(get(), "off1"));
    expect(res.status).toBe(404);
    expect(flags.isFeatureEnabled).toHaveBeenCalledWith("onboarding-journeys", "stu", expect.anything(), expect.any(Request));
  });

  it("sends a lab member to the member hub", async () => {
    auth.requireAuth.mockResolvedValue({ ok: true, user: { sub: "mem", type: "member" } });
    auth.isLabMemberSession.mockResolvedValue(true);
    const res = await thrown(loadPortalJourney(get(), "off1"));
    expect(res.headers.get("Location")).toBe("/education/off1/hub");
  });

  it("grants no edit rights on the journey", async () => {
    const found = await loadPortalJourney(get(), "off1");
    expect(found.role).toBeNull();
  });
});

describe("portal journey module", () => {
  it("loads a module of the offering's journey", async () => {
    const found = await loadPortalJourneyModule(get("/portal/education/off1/journey/a"), "off1", "a");
    expect(found.module.id).toBe("a");
    expect(found.submission).toBeNull();
  });

  it("sends an unknown module back to the portal journey map", async () => {
    const res = await thrown(loadPortalJourneyModule(get(), "off1", "nope"));
    expect(res.headers.get("Location")).toBe("/portal/education/off1/journey");
  });
});

describe("portal journey progress", () => {
  it("records progress for the signed-in student on the offering's journey", async () => {
    expect(await post({ intent: "complete", key: "a" })).toEqual({ ok: true, completed: ["a"] });
    expect(db.onboardingJourneyProgress.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { journeyId_userId: { journeyId: "j1", userId: "stu" } } }),
    );
  });

  it("ignores a journey id in the form", async () => {
    await post({ intent: "start", journeyId: "other" });
    expect(db.onboardingJourneyProgress.createMany).toHaveBeenCalledWith({
      data: [{ journeyId: "j1", userId: "stu" }],
      skipDuplicates: true,
    });
  });

  it("applies the member validation", async () => {
    const out = (await post({ intent: "complete", key: "b" })) as { init: { status: number } };
    expect(out.init.status).toBe(400);
    const unknown = (await post({ intent: "explode" })) as { init: { status: number } };
    expect(unknown.init.status).toBe(400);
    expect(db.onboardingJourneyProgress.upsert).not.toHaveBeenCalled();
  });

  it("writes nothing for a student who isn't enrolled", async () => {
    applicationStatus("Waitlisted");
    const res = await thrown(post({ intent: "complete", key: "a" }));
    expect(res.headers.get("Location")).toBe("/portal/education/off1");
    expect(db.onboardingJourneyProgress.upsert).not.toHaveBeenCalled();
  });

  it("resets only the student's own progress", async () => {
    db.onboardingJourneyProgress.deleteMany.mockResolvedValue({ count: 1 });
    await post({ intent: "reset" });
    expect(db.onboardingJourneyProgress.deleteMany).toHaveBeenCalledWith({ where: { journeyId: "j1", userId: "stu" } });
  });
});
