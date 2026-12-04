import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit, type EventTx } from "~/lib/events/emit.server";
import { linkChallengeForm, unlinkChallengeForm } from "~/hiring/lib/cycle-challenge.server";

const db = prisma as any;
const request = new Request("http://x");
const tx = {
  cycleDomainForm: { findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() },
} as unknown as EventTx & { cycleDomainForm: Record<string, ReturnType<typeof vi.fn>> };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  db.cycleDomainForm = {
    findUnique: vi.fn().mockResolvedValue(null),
    create: vi.fn().mockResolvedValue({ id: "cdf1" }),
    delete: vi.fn(),
  };
  tx.cycleDomainForm.findUnique.mockResolvedValue(null);
  tx.cycleDomainForm.create.mockResolvedValue({ id: "cdf1" });
});

describe("linkChallengeForm", () => {
  it("creates the link and emits added with the audit's created flag", async () => {
    expect(await linkChallengeForm({ cycleId: "c1", domainId: "d1", formId: "f1", created: true, actorId: "u1", request })).toBe(true);
    expect(db.cycleDomainForm.create).toHaveBeenCalledWith({
      data: { applicationCycleId: "c1", domainId: "d1", formId: "f1" },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "hiring.cycle.challenge_form.changed",
      entityId: "cdf1",
      actor: { kind: "member", userId: "u1" },
      data: { cycleId: "c1", domainId: "d1", formId: "f1", change: "added" },
      auditMetadata: { created: true },
      request,
    });
  });

  it("does nothing when the form is already linked", async () => {
    db.cycleDomainForm.findUnique.mockResolvedValue({ id: "cdf1" });
    expect(await linkChallengeForm({ cycleId: "c1", domainId: "d1", formId: "f1", actorId: "u1" })).toBe(false);
    expect(db.cycleDomainForm.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed tx", async () => {
    await linkChallengeForm({ cycleId: "c1", domainId: "d1", formId: "f1", actorId: "u1" }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, expect.anything());
  });

  it("emits nothing when the create throws", async () => {
    db.cycleDomainForm.create.mockRejectedValue(new Error("boom"));
    await expect(linkChallengeForm({ cycleId: "c1", domainId: "d1", formId: "f1", actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("unlinkChallengeForm", () => {
  const link = { id: "cdf1", applicationCycleId: "c1", domainId: "d1", formId: "f1" };

  it("deletes the link and emits removed", async () => {
    await unlinkChallengeForm({ link, actorId: "u1", request });
    expect(db.cycleDomainForm.delete).toHaveBeenCalledWith({ where: { id: "cdf1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "hiring.cycle.challenge_form.changed",
      entityId: "cdf1",
      actor: { kind: "member", userId: "u1" },
      data: { cycleId: "c1", domainId: "d1", formId: "f1", change: "removed" },
      request,
    });
  });

  it("emits nothing when the delete throws", async () => {
    db.cycleDomainForm.delete.mockRejectedValue(new Error("boom"));
    await expect(unlinkChallengeForm({ link, actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
