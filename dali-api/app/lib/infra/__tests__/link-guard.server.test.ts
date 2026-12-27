import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, neonMock } = vi.hoisted(() => ({
  prismaMock: { project: { findFirst: vi.fn() } },
  neonMock: { neonConfigured: vi.fn(), listEndpoints: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("../neon.server", () => neonMock);

import { ProtectedResourceError } from "../guard.server";
import { InfraLinkError, assertInfraLinkable, assertNeonProjectUsable, infraLinkRefusal } from "../link-guard.server";

const KEYS = ["INFRA_PROTECTED_NEON_PROJECTS", "INFRA_PROTECTED_FLY_APPS", "DATABASE_URL", "DIRECT_URL"] as const;

beforeEach(() => {
  vi.resetAllMocks();
  for (const k of KEYS) delete process.env[k];
  neonMock.neonConfigured.mockReturnValue(true);
  neonMock.listEndpoints.mockResolvedValue([]);
  prismaMock.project.findFirst.mockResolvedValue(null);
});

describe("assertNeonProjectUsable", () => {
  it("refuses a Neon project on the protected list without asking Neon", async () => {
    process.env.INFRA_PROTECTED_NEON_PROJECTS = "np-1, np-2";
    await expect(assertNeonProjectUsable("np-2")).rejects.toBeInstanceOf(ProtectedResourceError);
    expect(neonMock.listEndpoints).not.toHaveBeenCalled();
  });

  it("refuses the Neon project this app's own database runs in, even when the list is empty", async () => {
    process.env.DATABASE_URL = "postgresql://u:p@ep-own-db-1-pooler.us-east-2.aws.neon.tech/dali";
    neonMock.listEndpoints.mockResolvedValue([{ id: "ep-other" }, { id: "ep-own-db-1" }]);
    await expect(assertNeonProjectUsable("np-self")).rejects.toBeInstanceOf(ProtectedResourceError);
    expect(neonMock.listEndpoints).toHaveBeenCalledWith("np-self");
  });

  it("fails closed when Neon can't be asked", async () => {
    process.env.DATABASE_URL = "postgresql://u:p@ep-own-db-1.us-east-2.aws.neon.tech/dali";
    neonMock.listEndpoints.mockRejectedValue(new Error("neon 500"));
    await expect(assertNeonProjectUsable("np-x")).rejects.toThrow("neon 500");
  });

  it("allows another team's database", async () => {
    process.env.DATABASE_URL = "postgresql://u:p@ep-own-db-1.us-east-2.aws.neon.tech/dali";
    neonMock.listEndpoints.mockResolvedValue([{ id: "ep-team" }]);
    await expect(assertNeonProjectUsable("np-team")).resolves.toBeUndefined();
  });
});

describe("assertInfraLinkable", () => {
  it("refuses a protected Fly app", async () => {
    await expect(assertInfraLinkable("p1", { flyAppNames: ["dali-api-prod"] })).rejects.toBeInstanceOf(ProtectedResourceError);
  });

  it("refuses a resource another project has, naming the project", async () => {
    prismaMock.project.findFirst.mockResolvedValue({ name: "Atlas", neonProjectIds: ["np-1"], flyAppNames: [] });
    const err = await assertInfraLinkable("p1", { neonProjectIds: ["np-1"], flyAppNames: ["web"] }).catch((e) => e);
    expect(err).toBeInstanceOf(InfraLinkError);
    expect(infraLinkRefusal(err)).toBe("Atlas already has np-1.");
    expect(prismaMock.project.findFirst.mock.calls[0][0].where).toEqual({
      id: { not: "p1" },
      OR: [{ neonProjectIds: { hasSome: ["np-1"] } }, { flyAppNames: { hasSome: ["web"] } }],
    });
  });

  it("passes with nothing to check, without a query", async () => {
    await assertInfraLinkable("p1", {});
    expect(prismaMock.project.findFirst).not.toHaveBeenCalled();
  });

  it("asks Neon only about ids not already linked, but still refuses a linked id that is now protected", async () => {
    process.env.DATABASE_URL = "postgresql://u:p@ep-own-db-1.us-east-2.aws.neon.tech/dali";
    neonMock.listEndpoints.mockRejectedValue(new Error("neon 404"));
    await expect(
      assertInfraLinkable("p1", { neonProjectIds: ["np-old"] }, { linkedNeonIds: ["np-old"] }),
    ).resolves.toBeUndefined();
    expect(neonMock.listEndpoints).not.toHaveBeenCalled();

    await expect(
      assertInfraLinkable("p1", { neonProjectIds: ["np-old", "np-new"] }, { linkedNeonIds: ["np-old"] }),
    ).rejects.toThrow("neon 404");
    expect(neonMock.listEndpoints).toHaveBeenCalledWith("np-new");

    process.env.INFRA_PROTECTED_NEON_PROJECTS = "np-old";
    await expect(
      assertInfraLinkable("p1", { neonProjectIds: ["np-old"] }, { linkedNeonIds: ["np-old"] }),
    ).rejects.toBeInstanceOf(ProtectedResourceError);
  });

  it("does not describe an unrelated failure as a refusal", () => {
    expect(infraLinkRefusal(new Error("boom"))).toBeNull();
  });
});
