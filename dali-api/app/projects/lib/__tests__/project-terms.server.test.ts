import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { replaceProjectTerms } from "../project-terms.server";

const db = prisma as unknown as Record<string, any>;
const request = new Request("http://x");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.term = { findMany: vi.fn() };
  db.projectTerm = { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn(), createMany: vi.fn() };
});

describe("replaceProjectTerms", () => {
  it("deletes only removed terms, so kept rows keep their PI", async () => {
    db.term.findMany.mockResolvedValue([{ id: "t1" }, { id: "t2" }]);
    await replaceProjectTerms("p", ["t1", "t2"], "u1");
    expect(db.projectTerm.deleteMany).toHaveBeenCalledWith({ where: { projectId: "p", termId: { notIn: ["t1", "t2"] } } });
    expect(db.projectTerm.createMany).toHaveBeenCalledWith({
      data: [
        { projectId: "p", termId: "t1" },
        { projectId: "p", termId: "t2" },
      ],
      skipDuplicates: true,
    });
  });

  it("drops unknown term ids", async () => {
    db.term.findMany.mockResolvedValue([{ id: "t1" }]);
    await replaceProjectTerms("p", ["t1", "nope"], "u1");
    expect(db.projectTerm.createMany.mock.calls[0][0].data).toEqual([{ projectId: "p", termId: "t1" }]);
  });

  it("clears every term when given none", async () => {
    db.projectTerm.findMany.mockResolvedValue([{ termId: "t1" }]);
    await replaceProjectTerms("p", [], "u1");
    expect(db.projectTerm.deleteMany).toHaveBeenCalledWith({ where: { projectId: "p", termId: { notIn: [] } } });
    expect(db.projectTerm.createMany).not.toHaveBeenCalled();
  });

  it("emits project.terms.changed with the added and removed terms", async () => {
    db.term.findMany.mockResolvedValue([{ id: "t2" }, { id: "t3" }]);
    db.projectTerm.findMany.mockResolvedValue([{ termId: "t1" }, { termId: "t2" }]);
    await replaceProjectTerms("p", ["t2", "t3"], "u1", request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.terms.changed",
      entityId: "p",
      actor: { kind: "member", userId: "u1" },
      data: { added: ["t3"], removed: ["t1"] },
      request,
    });
  });

  it("emits nothing when the set is unchanged", async () => {
    db.term.findMany.mockResolvedValue([{ id: "t1" }]);
    db.projectTerm.findMany.mockResolvedValue([{ termId: "t1" }]);
    await replaceProjectTerms("p", ["t1"], "u1");
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.term.findMany.mockResolvedValue([{ id: "t1" }]);
    db.projectTerm.createMany.mockRejectedValueOnce(new Error("db down"));
    await expect(replaceProjectTerms("p", ["t1"], "u1")).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction", async () => {
    db.term.findMany.mockResolvedValue([{ id: "t1" }]);
    const tx = { projectTerm: { deleteMany: vi.fn(), createMany: vi.fn() } };
    await replaceProjectTerms("p", ["t1"], "u1", undefined, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.projectTerm.createMany).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "project.terms.changed" }));
  });
});
