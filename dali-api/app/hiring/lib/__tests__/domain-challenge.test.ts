import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/cycle-challenge.server", () => ({ linkChallengeForm: vi.fn(), unlinkChallengeForm: vi.fn() }));
vi.mock("~/hiring/lib/cycle-update.server", () => ({ updateCycle: vi.fn() }));

vi.mock("~/forms/lib/form-binding.server", () => ({ withFormLock: vi.fn(async (_id: string, fn: () => unknown) => fn()), claimForm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { claimForm, withFormLock } from "~/forms/lib/form-binding.server";
import { linkChallengeForm, unlinkChallengeForm } from "~/hiring/lib/cycle-challenge.server";
import { addDomainChallenge, removeDomainChallenge } from "~/hiring/lib/application-form.server";

const mockPrisma = prisma as unknown as Record<string, any>;
const status = (newStatus: string) =>
  mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(claimForm).mockResolvedValue({ ok: true, movedFrom: [] });
  mockPrisma.applicationCycleStatusUpdate = { findFirst: vi.fn() };
  // createDomainChallengeForm bails out early when the cycle isn't found.
  mockPrisma.applicationCycle = { findUnique: vi.fn().mockResolvedValue(null) };
  mockPrisma.domain = { findUnique: vi.fn().mockResolvedValue(null) };
  mockPrisma.cycleDomainForm = {
    findUnique: vi.fn().mockResolvedValue({ id: "cdf-1", applicationCycleId: "c1", formId: "f1" }),
    delete: vi.fn(),
  };
  mockPrisma.domainApplication = { count: vi.fn().mockResolvedValue(0) };
  // The domain is live (ready) unless a test stages it.
  mockPrisma.domainApplicationCycle = { findUnique: vi.fn().mockResolvedValue({ isReady: true }) };
});
const staged = () => mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: false });

describe("addDomainChallenge", () => {
  it("creates the challenge in Draft", async () => {
    status("Draft");
    expect(await addDomainChallenge("c1", "d1", "u1")).toBeNull();
    expect(mockPrisma.applicationCycle.findUnique).toHaveBeenCalled();
  });

  it("links a picked form instead of creating one", async () => {
    status("Draft");
    const request = new Request("http://x");
    expect(await addDomainChallenge("c1", "d1", "u1", "f2", request)).toBeNull();
    expect(claimForm).toHaveBeenCalledWith(
      expect.objectContaining({ formId: "f2", selfKey: "hiring-challenge:c1:d1", allowMove: false }),
    );
    expect(withFormLock).toHaveBeenCalledWith(expect.any(String), expect.any(Function));
    expect(linkChallengeForm).toHaveBeenCalledWith({ cycleId: "c1", domainId: "d1", formId: "f2", actorId: "u1", request });
    expect(mockPrisma.applicationCycle.findUnique).not.toHaveBeenCalled();
  });

  it("reports a missing or trashed form as not found, and links nothing", async () => {
    status("Draft");
    vi.mocked(claimForm).mockResolvedValue({ ok: false, error: "That form no longer exists.", status: 404 });
    expect(await addDomainChallenge("c1", "d1", "u1", "gone")).toBe("not-found");
    expect(linkChallengeForm).not.toHaveBeenCalled();
  });

  it("hands back the refusal when the form is used elsewhere, and moves it when allowed", async () => {
    status("Draft");
    const refusal = { ok: false as const, error: "Used elsewhere", status: 409, needsMove: true };
    vi.mocked(claimForm).mockResolvedValue(refusal);
    expect(await addDomainChallenge("c1", "d1", "u1", "f2")).toEqual(refusal);
    expect(linkChallengeForm).not.toHaveBeenCalled();
    await addDomainChallenge("c1", "d1", "u1", "f2", undefined, true);
    expect(claimForm).toHaveBeenLastCalledWith(expect.objectContaining({ allowMove: true }));
  });

  it("refuses once the cycle has opened and the domain is live", async () => {
    status("Open");
    expect(await addDomainChallenge("c1", "d1", "u1")).toBe("not-draft");
    expect(mockPrisma.applicationCycle.findUnique).not.toHaveBeenCalled();
  });

  it("still edits a domain staged into an Open cycle", async () => {
    status("Open");
    staged();
    expect(await addDomainChallenge("c1", "d1", "u1")).toBeNull();
    expect(mockPrisma.applicationCycle.findUnique).toHaveBeenCalled();
  });

  it("refuses a staged domain once review has started", async () => {
    status("UnderReview");
    staged();
    expect(await addDomainChallenge("c1", "d1", "u1")).toBe("not-draft");
  });
});

describe("removeDomainChallenge", () => {
  it("unlinks an unpicked form in Draft", async () => {
    status("Draft");
    const request = new Request("http://x");
    expect(await removeDomainChallenge("cdf-1", "c1", { actorId: "u1", request })).toBeNull();
    expect(unlinkChallengeForm).toHaveBeenCalledWith({
      link: { id: "cdf-1", applicationCycleId: "c1", formId: "f1" },
      actorId: "u1",
      request,
    });
  });

  it("keeps a form an applicant already picked", async () => {
    status("Draft");
    mockPrisma.domainApplication.count.mockResolvedValue(2);
    expect(await removeDomainChallenge("cdf-1", "c1", { actorId: "u1" })).toBe("in-use");
    expect(unlinkChallengeForm).not.toHaveBeenCalled();
  });

  it("won't touch another cycle's link, or a live domain's link after opening", async () => {
    expect(await removeDomainChallenge("cdf-1", "other-cycle", { actorId: "u1" })).toBe("not-found");
    status("Open");
    expect(await removeDomainChallenge("cdf-1", "c1", { actorId: "u1" })).toBe("not-draft");
    expect(unlinkChallengeForm).not.toHaveBeenCalled();
  });

  it("unlinks a staged domain's form in an Open cycle", async () => {
    status("Open");
    staged();
    expect(await removeDomainChallenge("cdf-1", "c1", { actorId: "u1" })).toBeNull();
    expect(unlinkChallengeForm).toHaveBeenCalledOnce();
  });
});
