import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit, emitMany, type EventTx } from "~/lib/events/emit.server";
import {
  createDomainApplication,
  updateDomainApplication,
  updateDomainApplications,
} from "~/hiring/lib/domain-application-write.server";

const db = prisma as any;
const request = new Request("http://x");
const txMocks = {
  domainApplication: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
};
const tx = txMocks as unknown as EventTx;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  db.domainApplication = {
    create: vi.fn().mockResolvedValue({ id: "da1" }),
    update: vi.fn(),
    updateMany: vi.fn(),
  };
  txMocks.domainApplication.create.mockResolvedValue({ id: "da1" });
});

describe("createDomainApplication", () => {
  it("creates the row and emits created as the applicant", async () => {
    const id = await createDomainApplication({
      data: { applicationId: "a1", domainId: "d1", answers: {} },
      change: "created",
      cycleId: "c1",
      actorId: "u1",
      request,
    });
    expect(id).toBe("da1");
    expect(db.domainApplication.create).toHaveBeenCalledWith({ data: { applicationId: "a1", domainId: "d1", answers: {} }, select: { id: true } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "hiring.domain_application.updated",
      entityId: "da1",
      actor: { kind: "member", userId: "u1" },
      data: { cycleId: "c1", change: "created" },
      request,
    });
  });

  it("uses a passed tx and emits nothing when the write throws", async () => {
    await createDomainApplication({ data: { applicationId: "a1", domainId: "d1", answers: {} }, change: "created", cycleId: "c1" }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(vi.mocked(emit).mock.calls[0]![0]).toBe(tx);
    vi.mocked(emit).mockClear();
    db.domainApplication.create.mockRejectedValue(new Error("boom"));
    await expect(
      createDomainApplication({ data: { applicationId: "a1", domainId: "d1", answers: {} }, change: "created", cycleId: "c1" }),
    ).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("updateDomainApplication", () => {
  it("updates the row and emits the change", async () => {
    await updateDomainApplication({ id: "da1", data: { selected: true }, change: "selected", cycleId: "c1", actorId: "u1" });
    expect(db.domainApplication.update).toHaveBeenCalledWith({ where: { id: "da1" }, data: { selected: true } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      db,
      expect.objectContaining({ entityId: "da1", data: { cycleId: "c1", change: "selected" } }),
    );
  });

  it("emits nothing when the write throws", async () => {
    db.domainApplication.update.mockRejectedValue(new Error("boom"));
    await expect(
      updateDomainApplication({ id: "da1", data: { selected: true }, change: "selected", cycleId: "c1" }),
    ).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("updateDomainApplications", () => {
  it("updates every id and emits one event each, as the system without an actor", async () => {
    await updateDomainApplications({ ids: ["da1", "da2"], data: { selected: false }, change: "deselected", cycleId: "c1" });
    expect(db.domainApplication.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["da1", "da2"] } }, data: { selected: false } });
    expect(vi.mocked(emitMany).mock.calls[0]![1]).toEqual([
      { type: "hiring.domain_application.updated", entityId: "da1", actor: { kind: "system" }, data: { cycleId: "c1", change: "deselected" }, request: undefined },
      { type: "hiring.domain_application.updated", entityId: "da2", actor: { kind: "system" }, data: { cycleId: "c1", change: "deselected" }, request: undefined },
    ]);
  });

  it("does nothing for an empty list", async () => {
    await updateDomainApplications({ ids: [], data: { selected: false }, change: "deselected", cycleId: "c1" });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
