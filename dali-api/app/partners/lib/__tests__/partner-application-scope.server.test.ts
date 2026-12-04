import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit, type EventTx } from "~/lib/events/emit.server";
import {
  addApplicationDomain,
  removeApplicationDomain,
  setApplicationDomainSpots,
  updateApplicationDomain,
} from "../partner-application-scope.server";

const db = prisma as any;
const request = new Request("http://x");
const actor = { kind: "member", userId: "u1" };
const tx = {
  partnerApplicationDomain: { create: vi.fn() },
} as unknown as EventTx & { partnerApplicationDomain: Record<string, ReturnType<typeof vi.fn>> };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  db.partnerApplicationDomain = {
    create: vi.fn().mockResolvedValue({ id: "ad1" }),
    update: vi.fn().mockResolvedValue({ applicationId: "a1", domainId: "d1" }),
    delete: vi.fn().mockResolvedValue({ applicationId: "a1", domainId: "d1" }),
    updateMany: vi.fn(),
    upsert: vi.fn(),
  };
  tx.partnerApplicationDomain.create.mockResolvedValue({ id: "ad2" });
});

describe("addApplicationDomain", () => {
  it("creates the row and emits on the application", async () => {
    expect(await addApplicationDomain({ applicationId: "a1", domainId: "d1", expectedMembers: 0, actorId: "u1", request })).toEqual({ id: "ad1" });
    expect(db.partnerApplicationDomain.create).toHaveBeenCalledWith({
      data: { applicationId: "a1", domainId: "d1", expectedMembers: 0 },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.application.scope.changed",
      entityId: "a1",
      actor,
      data: { change: "domain_added", domainId: "d1" },
      request,
    });
  });

  it("uses a passed tx and lets a duplicate error through without emitting", async () => {
    await addApplicationDomain({ applicationId: "a1", domainId: "d1", actorId: "u1" }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, expect.anything());
    vi.mocked(emit).mockClear();
    db.partnerApplicationDomain.create.mockRejectedValue({ code: "P2002" });
    await expect(addApplicationDomain({ applicationId: "a1", domainId: "d1", actorId: "u1" })).rejects.toMatchObject({ code: "P2002" });
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("updateApplicationDomain", () => {
  it("updates the row and emits on its application", async () => {
    await updateApplicationDomain({ id: "ad1", data: { expectedMembers: 2 }, actorId: "u1", request });
    expect(db.partnerApplicationDomain.update).toHaveBeenCalledWith({
      where: { id: "ad1" },
      data: { expectedMembers: 2 },
      select: { applicationId: true, domainId: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.application.scope.changed",
      entityId: "a1",
      actor,
      data: { change: "domain_updated", domainId: "d1" },
      request,
    });
  });

  it("emits nothing for a missing row", async () => {
    db.partnerApplicationDomain.update.mockRejectedValue({ code: "P2025" });
    await expect(updateApplicationDomain({ id: "x", data: {}, actorId: "u1" })).rejects.toMatchObject({ code: "P2025" });
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("removeApplicationDomain", () => {
  it("deletes the row and emits on its application", async () => {
    await removeApplicationDomain({ id: "ad1", actorId: "u1" });
    expect(db.partnerApplicationDomain.delete).toHaveBeenCalledWith({
      where: { id: "ad1" },
      select: { applicationId: true, domainId: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      db,
      expect.objectContaining({ entityId: "a1", data: { change: "domain_removed", domainId: "d1" } }),
    );
  });

  it("emits nothing when the delete throws", async () => {
    db.partnerApplicationDomain.delete.mockRejectedValue({ code: "P2025" });
    await expect(removeApplicationDomain({ id: "x", actorId: "u1" })).rejects.toBeTruthy();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("setApplicationDomainSpots", () => {
  it("zeroes the other domains, upserts the given ones and emits once", async () => {
    await setApplicationDomainSpots({ applicationId: "a1", roles: [{ domainId: "d1", slots: 3 }], actorId: "u1", request });
    expect(db.partnerApplicationDomain.updateMany).toHaveBeenCalledWith({
      where: { applicationId: "a1", domainId: { notIn: ["d1"] } },
      data: { expectedMembers: 0 },
    });
    expect(db.partnerApplicationDomain.upsert).toHaveBeenCalledWith({
      where: { applicationId_domainId: { applicationId: "a1", domainId: "d1" } },
      create: { applicationId: "a1", domainId: "d1", expectedMembers: 3 },
      update: { expectedMembers: 3 },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.application.scope.changed",
      entityId: "a1",
      actor,
      data: { change: "spots_set" },
      request,
    });
  });

  it("emits nothing when a write throws", async () => {
    db.partnerApplicationDomain.upsert.mockRejectedValue(new Error("boom"));
    await expect(
      setApplicationDomainSpots({ applicationId: "a1", roles: [{ domainId: "d1", slots: 1 }], actorId: "u1" }),
    ).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
