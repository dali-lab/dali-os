import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { isCore } from "~/lib/roles";
import {
  checkSessionJourneyModules,
  getJourneyActivity,
  getOfferingJourney,
  listPairableJourneys,
  pairJourney,
  setJourneyPublicized,
  setSessionJourneyModules,
  unpairJourney,
  withCurrentModuleLinks,
} from "../journey-link.server";

const db = vi.mocked(prisma, true);

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db)) as never;
  db.educationSession.findMany.mockResolvedValue([]);
});

describe("withCurrentModuleLinks", () => {
  const sessions = [{ id: "s1", journeyModuleIds: ["gone", "a"] }, { id: "s2", journeyModuleIds: [] }];

  it("leaves out modules that are no longer in the journey", () => {
    expect(withCurrentModuleLinks(sessions, { modules: [{ id: "a", title: "A" }] })).toEqual([
      { id: "s1", journeyModuleIds: ["a"] },
      { id: "s2", journeyModuleIds: [] },
    ]);
  });

  it("leaves out every link without a paired journey", () => {
    expect(withCurrentModuleLinks(sessions, null).flatMap((s) => s.journeyModuleIds)).toEqual([]);
  });
});

describe("getOfferingJourney", () => {
  it("summarizes the paired journey from its live content", async () => {
    db.educationOffering.findUnique.mockResolvedValue({
      journey: {
        id: "j1",
        draft: { title: "Draft title" },
        published: { title: "Live title", modules: [{ id: "a", title: "Setup" }, { id: "b", title: " " }] },
        publicizedAt: null,
        domain: { code: "WEB", displayName: "Web" },
      },
    } as never);
    expect(await getOfferingJourney("off1")).toEqual({
      id: "j1",
      title: "Live title",
      isPublished: true,
      publicized: false,
      domainSlug: "web",
      domainName: "Web",
      moduleCount: 2,
      modules: [
        { id: "a", title: "Setup" },
        { id: "b", title: "Untitled module" },
      ],
    });
  });

  it("is null without a pairing", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ journey: null } as never);
    expect(await getOfferingJourney("off1")).toBeNull();
  });
});

describe("pairJourney", () => {
  it("pairs an unpaired journey the user edits", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ id: "j1", offering: null, collaborators: [{ id: "c1" }] } as never);
    const request = new Request("http://x");
    expect(await pairJourney("off1", "j1", "u1", request)).toEqual({ ok: true });
    expect(db.educationOffering.update).toHaveBeenCalledWith({ where: { id: "off1" }, data: { journeyId: "j1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "education.offering.updated",
      entityId: "off1",
      actor: { kind: "member", userId: "u1" },
      data: { fields: ["journeyId"] },
      request,
    });
  });

  it("refuses a journey already paired with another offering", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ id: "j1", offering: { id: "other" }, collaborators: [{ id: "c1" }] } as never);
    expect(await pairJourney("off1", "j1", "u1")).toMatchObject({ status: 409 });
    expect(db.educationOffering.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("only looks up whether the pairing user collaborates on the journey", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ id: "j1", offering: null, collaborators: [{ id: "c1" }] } as never);
    await pairJourney("off1", "j1", "u1");
    expect(db.onboardingJourney.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({ collaborators: { where: { userId: "u1" }, select: { id: true } } }),
      }),
    );
  });

  it("refuses a journey the user can't edit, and says to duplicate it", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ id: "j1", offering: null, collaborators: [] } as never);
    vi.mocked(isCore).mockResolvedValue(false);
    const result = await pairJourney("off1", "j1", "u1");
    expect(result).toEqual({
      error: "You can only pair a journey you can edit. Duplicate it in Journeys to make your own copy.",
      status: 403,
    });
    expect(db.educationOffering.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("lets Core pair any unpaired journey", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ id: "j1", offering: null, collaborators: [] } as never);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await pairJourney("off1", "j1", "u1")).toEqual({ ok: true });
    expect(db.educationOffering.update).toHaveBeenCalledWith({ where: { id: "off1" }, data: { journeyId: "j1" } });
  });

  it("refuses a journey that doesn't exist", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(null);
    expect(await pairJourney("off1", "nope", "u1")).toMatchObject({ status: 404 });
  });
});

describe("unpairJourney", () => {
  it("clears the link", async () => {
    expect(await unpairJourney("off1", "u1")).toEqual({ ok: true });
    expect(db.educationOffering.update).toHaveBeenCalledWith({ where: { id: "off1" }, data: { journeyId: null } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, expect.objectContaining({
      type: "education.offering.updated",
      data: { fields: ["journeyId"] },
    }));
  });

  it("emits nothing when the update throws", async () => {
    db.educationOffering.update.mockRejectedValueOnce(new Error("db"));
    await expect(unpairJourney("off1", "u1")).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("setJourneyPublicized", () => {
  it("stamps and clears publicizedAt on the paired journey", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ journeyId: "j1" } as never);
    expect(await setJourneyPublicized("off1", true, "u1")).toEqual({ ok: true });
    expect(db.onboardingJourney.update.mock.calls[0][0].data.publicizedAt).toBeInstanceOf(Date);
    expect(await setJourneyPublicized("off1", false, "u1")).toEqual({ ok: true });
    expect(db.onboardingJourney.update.mock.calls[1][0].data).toEqual({ publicizedAt: null });
  });

  it("refuses when the offering has no journey", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ journeyId: null } as never);
    expect(await setJourneyPublicized("off1", true, "u1")).toMatchObject({ status: 400 });
    expect(db.onboardingJourney.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits journey.publicized.changed with the offering and flag", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ journeyId: "j1" } as never);
    const request = new Request("http://x");
    await setJourneyPublicized("off1", true, "u1", request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "journey.publicized.changed", entityId: "j1", actor: { kind: "member", userId: "u1" },
      data: { offeringId: "off1", publicized: true }, request,
    });
  });

  it("emits nothing when the update throws", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ journeyId: "j1" } as never);
    db.onboardingJourney.update.mockRejectedValueOnce(new Error("db"));
    await expect(setJourneyPublicized("off1", true, "u1")).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("listPairableJourneys", () => {
  it("lists only unpaired journeys, published ones newest first and then drafts, titled from live or draft", async () => {
    db.onboardingJourney.findMany.mockResolvedValue([
      {
        id: "b",
        draft: { title: "" },
        published: { title: "Live B", modules: [{ id: "m1" }, { id: "m2" }] },
        publishedAt: new Date("2026-11-02T15:00:00Z"),
        domain: { displayName: "Design" },
      },
      { id: "a", draft: { title: "Draft A", modules: [{ id: "m1" }] }, published: null, publishedAt: null, domain: { displayName: "Web" } },
      { id: "c", draft: { title: "Unpublished C" }, published: null, publishedAt: new Date("2026-01-01T00:00:00Z"), domain: { displayName: "Web" } },
    ] as never);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await listPairableJourneys("u1")).toEqual([
      { id: "b", title: "Live B", domainName: "Design", moduleCount: 2, publishedAt: "2026-11-02T15:00:00.000Z" },
      { id: "a", title: "Draft A", domainName: "Web", moduleCount: 1, publishedAt: null },
      { id: "c", title: "Unpublished C", domainName: "Web", moduleCount: 0, publishedAt: null },
    ]);
    expect(db.onboardingJourney.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { offering: null },
        orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      }),
    );
  });

  it("lists only journeys the user collaborates on unless they're Core", async () => {
    db.onboardingJourney.findMany.mockResolvedValue([] as never);
    vi.mocked(isCore).mockResolvedValue(false);
    const request = new Request("http://x");
    await listPairableJourneys("u1", request);
    expect(isCore).toHaveBeenCalledWith("u1", request);
    expect(db.onboardingJourney.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { offering: null, collaborators: { some: { userId: "u1" } } } }),
    );

    vi.mocked(isCore).mockResolvedValue(true);
    await listPairableJourneys("u1", request);
    expect(db.onboardingJourney.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { offering: null } }));
  });
});

const pairedJourney = (modules: unknown[]) => ({ journey: { id: "j1", draft: { modules: [] }, published: { modules } } });

describe("checkSessionJourneyModules", () => {
  it("accepts modules from the paired journey, deduped", async () => {
    db.educationOffering.findUnique.mockResolvedValue(pairedJourney([{ id: "a" }, { id: "b" }]) as never);
    expect(await checkSessionJourneyModules("off1", ["a", "b", "a"])).toEqual({ ids: ["a", "b"] });
  });

  it("reads the draft when the journey isn't published", async () => {
    db.educationOffering.findUnique.mockResolvedValue({
      journey: { draft: { modules: [{ id: "d" }] }, published: null },
    } as never);
    expect(await checkSessionJourneyModules("off1", ["d"])).toEqual({ ids: ["d"] });
  });

  it("refuses a module that isn't in the journey", async () => {
    db.educationOffering.findUnique.mockResolvedValue(pairedJourney([{ id: "a" }]) as never);
    expect(await checkSessionJourneyModules("off1", ["a", "x"])).toEqual({
      error: "That module isn't in this offering's journey.",
      status: 400,
    });
  });

  it("refuses modules without a paired journey, but allows clearing", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ journey: null } as never);
    expect(await checkSessionJourneyModules("off1", ["a"])).toMatchObject({ status: 400 });
    expect(await checkSessionJourneyModules("off1", [])).toEqual({ ids: [] });
  });
});

describe("setSessionJourneyModules", () => {
  it("saves the modules and records the session update", async () => {
    db.educationSession.findUnique.mockResolvedValue({ offeringId: "off1" } as never);
    db.educationOffering.findUnique.mockResolvedValue(pairedJourney([{ id: "a" }]) as never);
    expect(await setSessionJourneyModules("off1", "s1", ["a"], "u1")).toEqual({ ok: true });
    expect(db.educationSession.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { journeyModuleIds: ["a"] } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "education.session.updated",
      entityId: "s1",
      actor: { kind: "member", userId: "u1" },
      data: { offeringId: "off1", fields: ["journeyModuleIds"] },
      request: undefined,
    });
  });

  it("404s for a session of another offering", async () => {
    db.educationSession.findUnique.mockResolvedValue({ offeringId: "other" } as never);
    expect(await setSessionJourneyModules("off1", "s1", ["a"], "u1")).toMatchObject({ status: 404 });
    db.educationSession.findUnique.mockResolvedValue(null);
    expect(await setSessionJourneyModules("off1", "s1", ["a"], "u1")).toMatchObject({ status: 404 });
    expect(db.educationSession.update).not.toHaveBeenCalled();
  });

  it("saves nothing when a module fails the check", async () => {
    db.educationSession.findUnique.mockResolvedValue({ offeringId: "off1" } as never);
    db.educationOffering.findUnique.mockResolvedValue(pairedJourney([{ id: "a" }]) as never);
    expect(await setSessionJourneyModules("off1", "s1", ["x"], "u1")).toMatchObject({ status: 400 });
    expect(db.educationSession.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("getJourneyActivity", () => {
  const modules = [
    { id: "a", title: "Setup", quiz: { questions: [] } },
    { id: "b", title: "", studio: { kind: "canvas", criteria: [] } },
  ];

  it("is null without a paired journey", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ journey: null } as never);
    expect(await getJourneyActivity("off1")).toBeNull();
  });

  it("skips progress lookups when nobody is enrolled", async () => {
    db.educationOffering.findUnique.mockResolvedValue(pairedJourney(modules) as never);
    db.educationApplication.findMany.mockResolvedValue([]);
    expect(await getJourneyActivity("off1")).toMatchObject({ students: [] });
    expect(db.onboardingJourneyProgress.findMany).not.toHaveBeenCalled();
  });

  it("rolls up each approved student's modules, labs, quizzes and last activity", async () => {
    db.educationOffering.findUnique.mockResolvedValue(pairedJourney(modules) as never);
    db.educationApplication.findMany.mockResolvedValue([
      { id: "app1", applicantUserId: "u1", applicant: { firstName: "Ada", lastName: "Lovelace" } },
      { id: "app2", applicantUserId: "u2", applicant: { firstName: "Alan", lastName: "Turing" } },
    ] as never);
    db.onboardingJourneyProgress.findMany.mockResolvedValue([
      {
        userId: "u1",
        completed: ["a", "a#quiz", "b#lab", "gone"],
        createdAt: new Date("2026-09-01"),
        updatedAt: new Date("2026-09-03"),
      },
    ] as never);
    db.onboardingLabSubmission.findMany.mockResolvedValue([
      { userId: "u1", moduleId: "b", status: "Submitted", updatedAt: new Date("2026-09-05") },
    ] as never);

    const result = await getJourneyActivity("off1");

    expect(db.educationApplication.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { offeringId: "off1", status: "Approved" } }),
    );
    expect(result!.modules).toEqual([
      { id: "a", title: "Setup", hasLab: false, hasQuiz: true },
      { id: "b", title: "Untitled module", hasLab: true, hasQuiz: false },
    ]);
    expect(result!.students).toEqual([
      {
        applicationId: "app1",
        name: "Ada Lovelace",
        startedAt: new Date("2026-09-01"),
        lastActiveAt: new Date("2026-09-05"),
        done: 1,
        total: 2,
        modules: {
          a: { done: true, lab: false, quiz: true, labStatus: null },
          b: { done: false, lab: true, quiz: false, labStatus: "Submitted" },
        },
      },
      {
        applicationId: "app2",
        name: "Alan Turing",
        startedAt: null,
        lastActiveAt: null,
        done: 0,
        total: 2,
        modules: {
          a: { done: false, lab: false, quiz: false, labStatus: null },
          b: { done: false, lab: false, quiz: false, labStatus: null },
        },
      },
    ]);
  });
});
