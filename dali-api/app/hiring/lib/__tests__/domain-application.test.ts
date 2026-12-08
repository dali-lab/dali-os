import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/domain-application-write.server", () => ({
  createDomainApplication: vi.fn(),
  updateDomainApplication: vi.fn(),
  updateDomainApplications: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import {
  createDomainApplication,
  updateDomainApplication,
  updateDomainApplications,
} from "~/hiring/lib/domain-application-write.server";
import { reconcileDomainApplications } from "~/hiring/lib/domain-application";

const db = prisma as any;
const by = { cycleId: "c1", actorId: "u1", request: new Request("http://x") };

beforeEach(() => {
  vi.clearAllMocks();
  db.domainApplication = { findMany: vi.fn().mockResolvedValue([]) };
});

describe("reconcileDomainApplications", () => {
  it("creates a missing row through the owner", async () => {
    await reconcileDomainApplications({ applicationId: "a1", domainIds: ["d1"], challengeFormVersionByDomain: new Map([["d1", "v1"]]), by });
    expect(createDomainApplication).toHaveBeenCalledWith({
      data: { applicationId: "a1", domainId: "d1", challengeFormVersionId: "v1", answers: {} },
      change: "created",
      ...by,
    });
  });

  it("reselects a deselected row and records a changed challenge", async () => {
    db.domainApplication.findMany.mockResolvedValue([
      { id: "da1", domainId: "d1", selected: false, challengeFormVersionId: "v0" },
      { id: "da2", domainId: "d2", selected: true, challengeFormVersionId: "v0" },
    ]);
    await reconcileDomainApplications({
      applicationId: "a1",
      domainIds: ["d1", "d2"],
      challengeFormVersionByDomain: new Map([["d1", "v0"], ["d2", "v9"]]),
      by,
    });
    expect(updateDomainApplication).toHaveBeenCalledWith({ id: "da1", data: { selected: true }, change: "selected", ...by });
    expect(updateDomainApplication).toHaveBeenCalledWith({
      id: "da2",
      data: { challengeFormVersionId: "v9", answers: {} },
      change: "challenge_changed",
      ...by,
    });
  });

  it("deselects rows no longer wanted and leaves unchanged rows alone", async () => {
    db.domainApplication.findMany.mockResolvedValue([
      { id: "da1", domainId: "d1", selected: true, challengeFormVersionId: null },
      { id: "da2", domainId: "d2", selected: true, challengeFormVersionId: null },
    ]);
    await reconcileDomainApplications({ applicationId: "a1", domainIds: ["d1"], by });
    expect(updateDomainApplication).not.toHaveBeenCalled();
    expect(createDomainApplication).not.toHaveBeenCalled();
    expect(updateDomainApplications).toHaveBeenCalledWith({ ids: ["da2"], data: { selected: false }, change: "deselected", ...by });
  });
});
