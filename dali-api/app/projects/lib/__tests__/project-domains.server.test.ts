import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit, emitMany } from "~/lib/events/emit.server";
import { replaceProjectDomains, setProjectDomainScopes } from "../project-domains.server";

const db = prisma as unknown as Record<string, any>;
const request = new Request("http://x");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.domain = { findMany: vi.fn().mockResolvedValue([{ id: "d2" }, { id: "d3" }]) };
  db.projectDomain = {
    findMany: vi.fn().mockResolvedValue([{ domainId: "d1" }, { domainId: "d2" }]),
    deleteMany: vi.fn(),
    createMany: vi.fn(),
  };
});

describe("replaceProjectDomains", () => {
  it("replaces the set with only active domains", async () => {
    await replaceProjectDomains("p", ["d2", "d3", "inactive"], "u1");
    expect(db.domain.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["d2", "d3", "inactive"] }, active: true },
      select: { id: true },
    });
    expect(db.projectDomain.deleteMany).toHaveBeenCalledWith({ where: { projectId: "p" } });
    expect(db.projectDomain.createMany).toHaveBeenCalledWith({
      data: [
        { projectId: "p", domainId: "d2" },
        { projectId: "p", domainId: "d3" },
      ],
      skipDuplicates: true,
    });
  });

  it("emits project.domains.changed with the difference", async () => {
    await replaceProjectDomains("p", ["d2", "d3"], "u1", request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.domains.changed",
      entityId: "p",
      actor: { kind: "member", userId: "u1" },
      data: { added: ["d3"], removed: ["d1"] },
      request,
    });
  });

  it("emits nothing when the set is unchanged", async () => {
    db.domain.findMany.mockResolvedValue([{ id: "d1" }, { id: "d2" }]);
    await replaceProjectDomains("p", ["d1", "d2"], "u1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.projectDomain.createMany.mockRejectedValueOnce(new Error("db down"));
    await expect(replaceProjectDomains("p", ["d2", "d3"], "u1")).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction", async () => {
    const tx = { projectDomain: { deleteMany: vi.fn(), createMany: vi.fn() } };
    await replaceProjectDomains("p", ["d2", "d3"], "u1", undefined, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "project.domains.changed" }));
  });
});

describe("setProjectDomainScopes", () => {
  beforeEach(() => {
    db.projectDomainScope = {
      findMany: vi.fn().mockResolvedValue([
        { domainId: "d1", termId: "t1", scope: "Keep" },
        { domainId: "d2", termId: "t1", scope: "Old" },
      ]),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    };
  });

  it("writes only changed cells in one transaction and emits one event per changed cell", async () => {
    const n = await setProjectDomainScopes(
      "p",
      [
        { domainId: "d1", termId: "t1", scope: "Keep" },
        { domainId: "d2", termId: "t1", scope: "" },
        { domainId: "d3", termId: "t1", scope: "New" },
        { domainId: "d4", termId: "t1", scope: "" },
      ],
      "u1",
      request,
    );
    expect(n).toBe(2);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.projectDomainScope.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { projectId: "p", domainId: "d2", termId: "t1" },
    });
    expect(db.projectDomainScope.upsert).toHaveBeenCalledExactlyOnceWith({
      where: { projectId_domainId_termId: { projectId: "p", domainId: "d3", termId: "t1" } },
      update: { scope: "New", updatedById: "u1" },
      create: { projectId: "p", domainId: "d3", termId: "t1", scope: "New", updatedById: "u1" },
    });
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(db, [
      {
        type: "project.domain_scope.set",
        entityId: "p",
        actor: { kind: "member", userId: "u1" },
        data: { domainId: "d2", termId: "t1", cleared: true },
        request,
      },
      {
        type: "project.domain_scope.set",
        entityId: "p",
        actor: { kind: "member", userId: "u1" },
        data: { domainId: "d3", termId: "t1", cleared: false },
        request,
      },
    ]);
  });

  it("does nothing when no cell changed", async () => {
    expect(await setProjectDomainScopes("p", [{ domainId: "d1", termId: "t1", scope: "Keep" }], "u1")).toBe(0);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("emits nothing when a write throws", async () => {
    db.projectDomainScope.upsert.mockRejectedValue(new Error("boom"));
    await expect(
      setProjectDomainScopes("p", [{ domainId: "d3", termId: "t1", scope: "New" }], "u1"),
    ).rejects.toThrow("boom");
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("uses a passed tx instead of opening one", async () => {
    const tx = { projectDomainScope: { upsert: vi.fn() } } as never;
    await setProjectDomainScopes("p", [{ domainId: "d3", termId: "t1", scope: "New" }], "u1", undefined, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(vi.mocked(emitMany).mock.calls[0]![0]).toBe(tx);
  });
});
