import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  getOfferingJourney,
  listPairableJourneys,
  pairJourney,
  setJourneyPublicized,
  unpairJourney,
} from "../journey-link.server";

const db = vi.mocked(prisma, true);

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db)) as never;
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
  it("pairs an unpaired journey", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ id: "j1", offering: null } as never);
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
    db.onboardingJourney.findUnique.mockResolvedValue({ id: "j1", offering: { id: "other" } } as never);
    expect(await pairJourney("off1", "j1", "u1")).toMatchObject({ status: 409 });
    expect(db.educationOffering.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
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
  it("lists only unpaired journeys, newest first, titled from live or draft", async () => {
    db.onboardingJourney.findMany.mockResolvedValue([
      { id: "a", draft: { title: "Draft A" }, published: null, domain: { displayName: "Web" } },
      { id: "b", draft: { title: "" }, published: { title: "Live B" }, domain: { displayName: "Design" } },
    ] as never);
    expect(await listPairableJourneys()).toEqual([
      { id: "a", title: "Draft A", domainName: "Web" },
      { id: "b", title: "Live B", domainName: "Design" },
    ]);
    expect(db.onboardingJourney.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { offering: null } }),
    );
  });
});
