import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  createWorkExperience,
  deleteWorkExperience,
  importWorkExperiences,
  updateWorkExperience,
} from "../work-experience-writes.server";

const db = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.workExperience.create.mockResolvedValue({});
  db.workExperience.createMany.mockResolvedValue({ count: 2 });
  db.workExperience.updateMany.mockResolvedValue({ count: 1 });
  db.workExperience.deleteMany.mockResolvedValue({ count: 1 });
});

const job = { company: "Acme", position: "Dev", startDate: new Date(0) };
const emitted = (change: string, count: number, actor = "u1") => ({
  type: "member.work_experience.changed",
  entityId: "u1",
  actor: { kind: "member", userId: actor },
  data: { change, count },
});

describe("work history writes", () => {
  it("create pins the row to the owner and emits created", async () => {
    await createWorkExperience({ userId: "u1", data: job });
    expect(db.workExperience.create).toHaveBeenCalledWith({ data: { ...job, userId: "u1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, emitted("created", 1));
  });

  it("import emits one event with the row count", async () => {
    await importWorkExperiences({ userId: "u1", rows: [{ ...job, userId: "u1" }, { ...job, userId: "u1" }] });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, emitted("imported", 2));
  });

  it("update is scoped to the owner, attributed to the editor, and silent when nothing matched", async () => {
    await updateWorkExperience({ userId: "u1", actorId: "admin", where: { id: "e1" }, data: { position: "Lead" } });
    expect(db.workExperience.updateMany).toHaveBeenCalledWith({ where: { id: "e1", userId: "u1" }, data: { position: "Lead" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, emitted("updated", 1, "admin"));
    vi.mocked(emit).mockClear();
    db.workExperience.updateMany.mockResolvedValue({ count: 0 });
    await updateWorkExperience({ userId: "u1", where: { id: "other" }, data: {} });
    expect(emit).not.toHaveBeenCalled();
  });

  it("delete is scoped to the owner and silent when nothing matched", async () => {
    await deleteWorkExperience({ userId: "u1", experienceId: "e1" });
    expect(db.workExperience.deleteMany).toHaveBeenCalledWith({ where: { id: "e1", userId: "u1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, emitted("deleted", 1));
    vi.mocked(emit).mockClear();
    db.workExperience.deleteMany.mockResolvedValue({ count: 0 });
    await deleteWorkExperience({ userId: "u1", experienceId: "e2" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.workExperience.create.mockRejectedValue(new Error("boom"));
    await expect(createWorkExperience({ userId: "u1", data: job })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { workExperience: { create: vi.fn() } };
    await createWorkExperience({ userId: "u1", data: job }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });
});
