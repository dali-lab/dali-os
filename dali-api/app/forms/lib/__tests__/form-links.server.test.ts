import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/cycle-update.server", () => ({ updateCycle: vi.fn() }));
vi.mock("~/hiring/lib/cycle-challenge.server", () => ({ unlinkChallengeForm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { updateCycle } from "~/hiring/lib/cycle-update.server";
import { unlinkChallengeForm } from "~/hiring/lib/cycle-challenge.server";
import { loadFormHiringLinks, unlinkHiringForm } from "~/forms/lib/form-links.server";

const db = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  db.applicationCycle = { findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn().mockResolvedValue({ applicationFormId: "f1" }), update: vi.fn() };
  db.cycleDomainForm = { findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn(), delete: vi.fn() };
  db.applicationCycleStatusUpdate = { findFirst: vi.fn().mockResolvedValue(null) };
  db.domainApplication = { count: vi.fn().mockResolvedValue(0) };
});

describe("loadFormHiringLinks", () => {
  it("lists application and challenge links, locking any cycle past Draft", async () => {
    db.applicationCycle.findMany.mockResolvedValue([
      { id: "c1", name: "26F", statusUpdates: [{ newStatus: "Open" }] },
      { id: "c2", name: "27W", statusUpdates: [] },
    ]);
    db.cycleDomainForm.findMany.mockResolvedValue([
      {
        id: "cdf1",
        applicationCycle: { id: "c1", name: "26F", statusUpdates: [{ newStatus: "Draft" }] },
        domain: { displayName: "Design" },
      },
    ]);

    const links = await loadFormHiringLinks("f1");

    expect(links).toEqual([
      {
        linkType: "application",
        label: "26F, application form",
        cycleId: "c1",
        cycleName: "26F",
        cycleStatus: "Open",
        locked: true,
        lockReason: "Cycle is no longer a draft",
      },
      {
        linkType: "application",
        label: "27W, application form",
        cycleId: "c2",
        cycleName: "27W",
        cycleStatus: "Draft",
        locked: false,
        lockReason: undefined,
      },
      {
        linkType: "challenge",
        label: "26F, Design challenge",
        cycleId: "c1",
        cycleName: "26F",
        cycleStatus: "Draft",
        cycleDomainFormId: "cdf1",
        domainName: "Design",
        locked: false,
        lockReason: undefined,
      },
    ]);
  });

  it("looks up links by this form id on both tables", async () => {
    await loadFormHiringLinks("f1");

    expect(db.applicationCycle.findMany.mock.calls[0][0].where).toEqual({ applicationFormId: "f1" });
    expect(db.cycleDomainForm.findMany.mock.calls[0][0].where).toEqual({ formId: "f1" });
  });
});

describe("unlinkHiringForm, application form", () => {
  it("clears the cycle's application form while the cycle is a draft", async () => {
    const res = await unlinkHiringForm({ formId: "f1", linkType: "application", cycleId: "c1" }, "u1");

    expect(res).toEqual({ ok: true });
    expect(updateCycle).toHaveBeenCalledWith({ cycleId: "c1", data: { applicationFormId: null }, actorId: "u1" });
  });

  it("requires a cycle id", async () => {
    expect(await unlinkHiringForm({ formId: "f1", linkType: "application" }, "u1")).toEqual({
      error: "cycleId is required for application unlink",
    });
    expect(updateCycle).not.toHaveBeenCalled();
  });

  it("refuses when the cycle's application form is a different form", async () => {
    db.applicationCycle.findUnique.mockResolvedValue({ applicationFormId: "f-other" });

    expect(await unlinkHiringForm({ formId: "f1", linkType: "application", cycleId: "c1" }, "u1")).toEqual({
      error: "This cycle isn't linked to this form",
    });
    expect(updateCycle).not.toHaveBeenCalled();
  });

  it("refuses when the cycle doesn't exist", async () => {
    db.applicationCycle.findUnique.mockResolvedValue(null);

    expect(await unlinkHiringForm({ formId: "f1", linkType: "application", cycleId: "c1" }, "u1")).toEqual({
      error: "This cycle isn't linked to this form",
    });
    expect(updateCycle).not.toHaveBeenCalled();
  });

  it("refuses once the latest status is past Draft", async () => {
    db.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });

    expect(await unlinkHiringForm({ formId: "f1", linkType: "application", cycleId: "c1" }, "u1")).toEqual({
      error: "Can't unlink this form because the cycle is no longer a draft.",
    });
    expect(updateCycle).not.toHaveBeenCalled();
  });
});

describe("unlinkHiringForm, challenge form", () => {
  beforeEach(() => {
    db.cycleDomainForm.findUnique.mockResolvedValue({ id: "cdf1", formId: "f1", applicationCycleId: "c1" });
  });

  it("deletes the link when the cycle is a draft and nobody answered it", async () => {
    const res = await unlinkHiringForm({ formId: "f1", linkType: "challenge", cycleDomainFormId: "cdf1" }, "u1");

    expect(res).toEqual({ ok: true });
    expect(unlinkChallengeForm).toHaveBeenCalledWith({
      link: { id: "cdf1", formId: "f1", applicationCycleId: "c1" },
      actorId: "u1",
    });
  });

  it("requires a link id", async () => {
    expect(await unlinkHiringForm({ formId: "f1", linkType: "challenge" }, "u1")).toEqual({
      error: "cycleDomainFormId is required for challenge unlink",
    });
  });

  it("reports a missing link", async () => {
    db.cycleDomainForm.findUnique.mockResolvedValue(null);

    expect(await unlinkHiringForm({ formId: "f1", linkType: "challenge", cycleDomainFormId: "cdf1" }, "u1")).toEqual({
      error: "Challenge form link not found",
    });
  });

  it("refuses when the link belongs to a different form", async () => {
    db.cycleDomainForm.findUnique.mockResolvedValue({ id: "cdf1", formId: "f-other", applicationCycleId: "c1" });

    expect(await unlinkHiringForm({ formId: "f1", linkType: "challenge", cycleDomainFormId: "cdf1" }, "u1")).toEqual({
      error: "Challenge form link not found",
    });
    expect(unlinkChallengeForm).not.toHaveBeenCalled();
  });

  it("refuses once the cycle is past Draft", async () => {
    db.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "UnderReview" });

    const res = await unlinkHiringForm({ formId: "f1", linkType: "challenge", cycleDomainFormId: "cdf1" }, "u1");

    expect(res).toEqual({ error: "Can't unlink this form because the cycle is no longer a draft." });
    expect(unlinkChallengeForm).not.toHaveBeenCalled();
  });

  it("refuses when an applicant in that cycle already answered a version of the form", async () => {
    db.domainApplication.count.mockResolvedValue(2);

    const res = await unlinkHiringForm({ formId: "f1", linkType: "challenge", cycleDomainFormId: "cdf1" }, "u1");

    expect(res).toEqual({ error: "Can't unlink this challenge form because applicants have already answered it." });
    expect(db.domainApplication.count).toHaveBeenCalledWith({
      where: { challengeFormVersion: { formId: "f1" }, application: { applicationCycleId: "c1" } },
    });
    expect(unlinkChallengeForm).not.toHaveBeenCalled();
  });
});
