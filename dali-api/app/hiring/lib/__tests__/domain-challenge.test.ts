import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/cycle-challenge.server", () => ({ linkChallengeForm: vi.fn(), unlinkChallengeForm: vi.fn() }));
vi.mock("~/hiring/lib/cycle-update.server", () => ({ updateCycle: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { linkChallengeForm, unlinkChallengeForm } from "~/hiring/lib/cycle-challenge.server";
import { addDomainChallenge, removeDomainChallenge } from "~/hiring/lib/application-form.server";

const mockPrisma = prisma as unknown as Record<string, any>;
const status = (newStatus: string) =>
  mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus });

beforeEach(() => {
  vi.clearAllMocks();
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
    mockPrisma.form = { findUnique: vi.fn().mockResolvedValue({ id: "f2" }) };
    const request = new Request("http://x");
    expect(await addDomainChallenge("c1", "d1", "u1", "f2", request)).toBeNull();
    expect(linkChallengeForm).toHaveBeenCalledWith({ cycleId: "c1", domainId: "d1", formId: "f2", actorId: "u1", request });
    expect(mockPrisma.applicationCycle.findUnique).not.toHaveBeenCalled();

    mockPrisma.form.findUnique.mockResolvedValue(null);
    expect(await addDomainChallenge("c1", "d1", "u1", "gone")).toBe("not-found");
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
