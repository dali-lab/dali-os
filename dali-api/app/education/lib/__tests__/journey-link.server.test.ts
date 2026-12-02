import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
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
});

describe("getOfferingJourney", () => {
  it("summarizes the paired journey from its live content", async () => {
    db.educationOffering.findUnique.mockResolvedValue({
      journey: {
        id: "j1",
        draft: { title: "Draft title" },
        published: { title: "Live title", modules: [{ id: "a" }, { id: "b" }] },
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
    expect(await pairJourney("off1", "j1")).toEqual({ ok: true });
    expect(db.educationOffering.update).toHaveBeenCalledWith({ where: { id: "off1" }, data: { journeyId: "j1" } });
  });

  it("refuses a journey already paired with another offering", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue({ id: "j1", offering: { id: "other" } } as never);
    expect(await pairJourney("off1", "j1")).toMatchObject({ status: 409 });
    expect(db.educationOffering.update).not.toHaveBeenCalled();
  });

  it("refuses a journey that doesn't exist", async () => {
    db.onboardingJourney.findUnique.mockResolvedValue(null);
    expect(await pairJourney("off1", "nope")).toMatchObject({ status: 404 });
  });
});

describe("unpairJourney", () => {
  it("clears the link", async () => {
    expect(await unpairJourney("off1")).toEqual({ ok: true });
    expect(db.educationOffering.update).toHaveBeenCalledWith({ where: { id: "off1" }, data: { journeyId: null } });
  });
});

describe("setJourneyPublicized", () => {
  it("stamps and clears publicizedAt on the paired journey", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ journeyId: "j1" } as never);
    expect(await setJourneyPublicized("off1", true)).toEqual({ ok: true });
    expect(db.onboardingJourney.update.mock.calls[0][0].data.publicizedAt).toBeInstanceOf(Date);
    expect(await setJourneyPublicized("off1", false)).toEqual({ ok: true });
    expect(db.onboardingJourney.update.mock.calls[1][0].data).toEqual({ publicizedAt: null });
  });

  it("refuses when the offering has no journey", async () => {
    db.educationOffering.findUnique.mockResolvedValue({ journeyId: null } as never);
    expect(await setJourneyPublicized("off1", true)).toMatchObject({ status: 400 });
    expect(db.onboardingJourney.update).not.toHaveBeenCalled();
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
