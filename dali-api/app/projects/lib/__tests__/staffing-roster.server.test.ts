import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../staffing-events.server", () => ({ publishCycleChange: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { publishCycleChange } from "../staffing-events.server";
import {
  addExternalMentor,
  addStaffingBoardMember,
  removeExternalMentor,
  removeStaffingBoardMember,
  setStaffingMentorRole,
} from "../staffing-roster.server";

const db = prisma as any;
const actor = { kind: "member", userId: "lead" };
const ctx = { actorId: "lead" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.staffingMentorRole = { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({}) };
  db.externalMentor = {
    findUnique: vi.fn().mockResolvedValue(null),
    findUniqueOrThrow: vi.fn().mockResolvedValue({ id: "em0" }),
    createManyAndReturn: vi.fn().mockResolvedValue([{ id: "em1" }]),
    delete: vi.fn().mockResolvedValue({}),
  };
  db.staffingBoardMember = {
    findUnique: vi.fn().mockResolvedValue(null),
    createMany: vi.fn().mockResolvedValue({ count: 1 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
});

describe("setStaffingMentorRole", () => {
  it("upserts, emits with the user as entity, and publishes after commit", async () => {
    const out = await setStaffingMentorRole({ ...ctx, cycleId: "c1", userId: "u1", isMentor: false });
    expect(out).toEqual({ changed: true });
    expect(db.staffingMentorRole.upsert).toHaveBeenCalledWith({
      where: { staffingCycleId_userId: { staffingCycleId: "c1", userId: "u1" } },
      update: { isMentor: false },
      create: { staffingCycleId: "c1", userId: "u1", isMentor: false, createdById: "lead" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "staffing.mentor_role.set",
      entityId: "u1",
      actor,
      data: { cycleId: "c1", isMentor: false },
      request: undefined,
    });
    expect(publishCycleChange).toHaveBeenCalledWith("c1");
  });

  it("does nothing when the override already has that value", async () => {
    db.staffingMentorRole.findUnique.mockResolvedValue({ isMentor: true });
    expect(await setStaffingMentorRole({ ...ctx, cycleId: "c1", userId: "u1", isMentor: true })).toEqual({ changed: false });
    expect(db.staffingMentorRole.upsert).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(publishCycleChange).not.toHaveBeenCalled();
  });

  it("neither emits nor publishes when the write throws", async () => {
    db.staffingMentorRole.upsert.mockRejectedValue(new Error("boom"));
    await expect(setStaffingMentorRole({ ...ctx, cycleId: "c1", userId: "u1", isMentor: true })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(publishCycleChange).not.toHaveBeenCalled();
  });

  it("uses a passed tx instead of opening one", async () => {
    const tx = { staffingMentorRole: { upsert: vi.fn().mockResolvedValue({}) } } as any;
    await setStaffingMentorRole({ ...ctx, cycleId: "c1", userId: "u1", isMentor: true }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.staffingMentorRole.upsert).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "staffing.mentor_role.set" }));
  });
});

describe("external mentors", () => {
  const key = { cycleId: "c1", projectId: "p1", userId: "u1", domainId: "d1" };

  it("adds a new placement and emits staffing.external_mentor.added", async () => {
    expect(await addExternalMentor({ ...ctx, ...key })).toEqual({ id: "em1" });
    expect(db.externalMentor.createManyAndReturn).toHaveBeenCalledWith({
      data: [{ staffingCycleId: "c1", projectId: "p1", domainId: "d1", userId: "u1", createdById: "lead" }],
      skipDuplicates: true,
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "staffing.external_mentor.added",
      entityId: "em1",
      actor,
      data: key,
      request: undefined,
    });
    expect(publishCycleChange).toHaveBeenCalledWith("c1");
  });

  it("returns the existing placement without a write or event", async () => {
    db.externalMentor.createManyAndReturn.mockResolvedValue([]);
    expect(await addExternalMentor({ ...ctx, ...key })).toEqual({ id: "em0" });
    expect(emit).not.toHaveBeenCalled();
    expect(publishCycleChange).not.toHaveBeenCalled();
  });

  it("removes a placement, emitting its cycle, project, user and domain", async () => {
    db.externalMentor.findUnique.mockResolvedValue({
      staffingCycleId: "c9",
      projectId: "p1",
      userId: "u1",
      domainId: "d1",
    });
    expect(await removeExternalMentor({ ...ctx, id: "em1" })).toEqual({ removed: true });
    expect(db.externalMentor.delete).toHaveBeenCalledWith({ where: { id: "em1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "staffing.external_mentor.removed",
      entityId: "em1",
      actor,
      data: { cycleId: "c9", projectId: "p1", userId: "u1", domainId: "d1" },
      request: undefined,
    });
    expect(publishCycleChange).toHaveBeenCalledWith("c9");
  });

  it("reports removed false for an unknown id without events", async () => {
    expect(await removeExternalMentor({ ...ctx, id: "gone" })).toEqual({ removed: false });
    expect(emit).not.toHaveBeenCalled();
    expect(publishCycleChange).not.toHaveBeenCalled();
  });
});

describe("board members", () => {
  it("adds a member and emits staffing.board_member.added", async () => {
    expect(await addStaffingBoardMember({ ...ctx, cycleId: "c1", userId: "u1" })).toEqual({ added: true });
    expect(db.staffingBoardMember.createMany).toHaveBeenCalledWith({
      data: [{ userId: "u1", staffingCycleId: "c1", addedById: "lead" }],
      skipDuplicates: true,
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "staffing.board_member.added",
      entityId: "u1",
      actor,
      data: { cycleId: "c1" },
      request: undefined,
    });
    expect(publishCycleChange).toHaveBeenCalledWith("c1");
  });

  it("is a no-op when the member is already on the board", async () => {
    db.staffingBoardMember.createMany.mockResolvedValue({ count: 0 });
    expect(await addStaffingBoardMember({ ...ctx, cycleId: "c1", userId: "u1" })).toEqual({ added: false });
    expect(emit).not.toHaveBeenCalled();
    expect(publishCycleChange).not.toHaveBeenCalled();
  });

  it("removes a member and emits only when a row was deleted", async () => {
    expect(await removeStaffingBoardMember({ ...ctx, cycleId: "c1", userId: "u1" })).toEqual({ removed: true });
    expect(db.staffingBoardMember.deleteMany).toHaveBeenCalledWith({ where: { staffingCycleId: "c1", userId: "u1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "staffing.board_member.removed",
      entityId: "u1",
      actor,
      data: { cycleId: "c1" },
      request: undefined,
    });
    vi.mocked(emit).mockClear();
    vi.mocked(publishCycleChange).mockClear();
    db.staffingBoardMember.deleteMany.mockResolvedValue({ count: 0 });
    expect(await removeStaffingBoardMember({ ...ctx, cycleId: "c1", userId: "u1" })).toEqual({ removed: false });
    expect(emit).not.toHaveBeenCalled();
    expect(publishCycleChange).not.toHaveBeenCalled();
  });
});
