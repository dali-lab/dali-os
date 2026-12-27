import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ infraFlyOrgToken: { findUnique: vi.fn(), upsert: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("../crypto.server", () => ({ encryptSecret: vi.fn((v: string) => `enc(${v})`) }));
vi.mock("../fly.server", async (orig) => ({ ...(await orig<typeof import("../fly.server")>()), listApps: vi.fn() }));

import * as fly from "../fly.server";
import { saveFlyOrgToken, verifyFlyOrgToken } from "../fly-org.server";

beforeEach(() => vi.resetAllMocks());

describe("verifyFlyOrgToken", () => {
  it("counts the org's apps when Fly accepts the token", async () => {
    vi.mocked(fly.listApps).mockResolvedValue([{}, {}]);
    expect(await verifyFlyOrgToken("t", "trail")).toEqual({ ok: true, apps: 2 });
  });
  it.each([401, 403, 404])("says the token was refused on %s", async (status) => {
    vi.mocked(fly.listApps).mockRejectedValue(new fly.FlyApiError(status, "raw"));
    expect(await verifyFlyOrgToken("t", "trail")).toEqual({
      ok: false,
      status: 400,
      error: "Fly didn't accept this token for trail. It needs to be an org token for that org.",
    });
  });
  it("says Fly could not be reached on other failures", async () => {
    vi.mocked(fly.listApps).mockRejectedValue(new Error("down"));
    expect(await verifyFlyOrgToken("t", "trail")).toMatchObject({ ok: false, status: 502 });
  });
});

describe("saveFlyOrgToken", () => {
  it("stores the token encrypted and says whether it replaced one", async () => {
    db.infraFlyOrgToken.findUnique.mockResolvedValue({ orgSlug: "trail" });
    expect(await saveFlyOrgToken("trail", "FlyV1 x", "u1")).toEqual({ replaced: true });
    expect(db.infraFlyOrgToken.upsert).toHaveBeenCalledWith({
      where: { orgSlug: "trail" },
      create: { orgSlug: "trail", tokenEnc: "enc(FlyV1 x)", createdById: "u1" },
      update: { tokenEnc: "enc(FlyV1 x)", createdById: "u1" },
    });
  });
});
