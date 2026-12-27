import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { saveProjectShowcase } from "../project-showcase.server";

const db = prisma as unknown as {
  $transaction: ReturnType<typeof vi.fn>;
  projectShowcase: Record<"findUnique" | "upsert", ReturnType<typeof vi.fn>>;
};
const actor = { kind: "member", userId: "u1" };
const request = new Request("http://x");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.projectShowcase.findUnique.mockResolvedValue({ status: "Draft" });
  db.projectShowcase.upsert.mockResolvedValue({ status: "Draft" });
});

describe("saveProjectShowcase", () => {
  it("upserts with the editor stamped and emits project.showcase.updated for content fields", async () => {
    await saveProjectShowcase({ projectId: "p1", actorId: "u1", data: { tagline: "x", year: 2026 }, request });
    expect(db.projectShowcase.upsert).toHaveBeenCalledWith({
      where: { projectId: "p1" },
      create: { projectId: "p1", updatedById: "u1", tagline: "x", year: 2026 },
      update: { updatedById: "u1", tagline: "x", year: 2026 },
      select: { status: true },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.showcase.updated",
      entityId: "p1",
      actor,
      data: { fields: ["tagline", "year"] },
      request,
    });
  });

  it("emits project.showcase.status.changed, audited, when the status flips", async () => {
    await saveProjectShowcase({ projectId: "p1", actorId: "u1", data: { status: "Published" }, request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.showcase.status.changed",
      entityId: "p1",
      actor,
      data: { from: "Draft", to: "Published" },
      auditMetadata: { projectId: "p1", status: "Published" },
      request,
    });
  });

  it("treats a missing row as NotStarted", async () => {
    db.projectShowcase.findUnique.mockResolvedValue(null);
    await saveProjectShowcase({ projectId: "p1", actorId: "u1", data: { status: "Published" } });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { from: "NotStarted", to: "Published" } });
  });

  it("emits both events when content and status change together", async () => {
    await saveProjectShowcase({ projectId: "p1", actorId: "u1", data: { tagline: "x", status: "Published" } });
    expect(vi.mocked(emit).mock.calls.map((c) => c[1].type)).toEqual([
      "project.showcase.updated",
      "project.showcase.status.changed",
    ]);
  });

  it("emits no status event when the status is unchanged", async () => {
    await saveProjectShowcase({ projectId: "p1", actorId: "u1", data: { status: "Draft" } });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the upsert throws", async () => {
    db.projectShowcase.upsert.mockRejectedValueOnce(new Error("db down"));
    await expect(saveProjectShowcase({ projectId: "p1", actorId: "u1", data: { tagline: "x" } })).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction", async () => {
    const tx = { projectShowcase: { upsert: vi.fn().mockResolvedValue({ status: "Draft" }) } };
    await saveProjectShowcase({ projectId: "p1", actorId: "u1", data: { tagline: "x" } }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "project.showcase.updated" }));
  });

  describe("stored image keys", () => {
    const hero = "uploads/project-images/p1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1.webp";
    const clip = "uploads/project-images/p1/media/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1.mp4";
    const foreign = [
      "uploads/project-images/p2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.webp",
      "uploads/resumes/u2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.pdf",
      "uploads/drive-files/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1_notes.pdf",
      "uploads/expense-receipts/u2/r1",
    ];

    it("saves images uploaded for this project and plain links", async () => {
      await saveProjectShowcase({
        projectId: "p1",
        actorId: "u1",
        data: { heroImageUrl: hero, media: [{ type: "video", src: clip }, { type: "image", src: "https://example.com/a.png" }] },
      });
      expect(db.projectShowcase.upsert).toHaveBeenCalledOnce();
    });

    it.each(foreign)("refuses %s as the hero image", async (heroImageUrl) => {
      await expect(saveProjectShowcase({ projectId: "p1", actorId: "u1", data: { heroImageUrl } })).rejects.toThrow(
        "That image wasn't uploaded for this project",
      );
      expect(db.projectShowcase.upsert).not.toHaveBeenCalled();
    });

    it.each(foreign)("refuses %s in the gallery", async (src) => {
      await expect(
        saveProjectShowcase({ projectId: "p1", actorId: "u1", data: { media: [{ type: "image", src: clip }, { type: "image", src }] } }),
      ).rejects.toThrow("That image wasn't uploaded for this project");
      expect(db.projectShowcase.upsert).not.toHaveBeenCalled();
    });

    it("keeps what the showcase or the project cover already points at", async () => {
      db.projectShowcase.findUnique.mockResolvedValue({
        status: "Draft",
        heroImageUrl: "uploads/legacy/hero.png",
        media: [{ type: "image", src: "uploads/legacy/shot.png" }],
        project: { imageUrl: "uploads/legacy/cover.png" },
      });
      await saveProjectShowcase({
        projectId: "p1",
        actorId: "u1",
        data: { heroImageUrl: "uploads/legacy/cover.png", media: [{ type: "image", src: "uploads/legacy/shot.png" }] },
      });
      expect(db.projectShowcase.upsert).toHaveBeenCalledOnce();
    });
  });
});
