import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ $queryRaw: vi.fn(), $executeRaw: vi.fn() }));
const embed = vi.hoisted(() => ({
  isImageEmbedConfigured: vi.fn(() => true),
  currentEmbedModel: vi.fn(() => "m@1"),
  embedImages: vi.fn(),
  isEmbedding: (v: unknown) => Array.isArray(v) && v.length === 3,
  vectorLiteral: (v: number[]) => `[${v.join(",")}]`,
}));

const s3 = vi.hoisted(() => ({ isS3Configured: vi.fn(() => true) }));
const appEnv = vi.hoisted(() => ({ getAppEnv: vi.fn(() => "prod") }));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/s3.server", () => s3);
vi.mock("~/lib/app-env", () => appEnv);
vi.mock("~/lib/gallery-embed.server", () => embed);
vi.mock("~/community/lib/gallery-base.server", () => ({
  galleryImageUrl: vi.fn(async (key: string) => `https://s3.test/${key}`),
}));

import { BATCH_FAILURE_RETRY_MS, resetGalleryEmbedFailures, runGalleryEmbed } from "../gallery-embed.server";
import { JOBS } from "../registry";

const ctx = (batchSize = 25, now = new Date("2026-12-02T12:00:00Z")) => ({ now, lastSuccessAt: null, settings: { batchSize } });
const row = (id: string, keys: Partial<{ imageKey: string; displayKey: string | null; thumbKey: string | null }> = {}) => ({
  id,
  imageKey: `orig-${id}`,
  displayKey: null,
  thumbKey: null,
  ...keys,
});

const sqlText = (call: unknown[]) => (call[0] as string[]).join("?");

beforeEach(() => {
  vi.clearAllMocks();
  resetGalleryEmbedFailures();
  embed.isImageEmbedConfigured.mockReturnValue(true);
  s3.isS3Configured.mockReturnValue(true);
  db.$executeRaw.mockResolvedValue(1);
  appEnv.getAppEnv.mockReturnValue("prod");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const down = () => new Error("embedding service answered HTTP 401");

describe("gallery-embed job", () => {
  it("is registered every 2 minutes with a batch size of 25, at most 100", () => {
    const job = JOBS.find((j) => j.name === "gallery-embed")!;
    expect(job.intervalMinutes).toBe(2);
    expect(job.settings).toEqual([expect.objectContaining({ key: "batchSize", default: 25, max: 100 })]);
  });

  it("does nothing outside prod when embedding is not configured", async () => {
    appEnv.getAppEnv.mockReturnValue("staging");
    embed.isImageEmbedConfigured.mockReturnValue(false);
    expect(await runGalleryEmbed(ctx())).toEqual({ items: 0, note: "embedding not configured" });
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(embed.embedImages).not.toHaveBeenCalled();
  });

  it("does nothing outside prod when storage is not configured", async () => {
    appEnv.getAppEnv.mockReturnValue("dev");
    s3.isS3Configured.mockReturnValue(false);
    expect(await runGalleryEmbed(ctx())).toEqual({ items: 0, note: "storage not configured" });
    expect(db.$queryRaw).not.toHaveBeenCalled();
    expect(embed.embedImages).not.toHaveBeenCalled();
  });

  it("fails the run in prod when embedding or storage is not configured", async () => {
    embed.isImageEmbedConfigured.mockReturnValue(false);
    await expect(runGalleryEmbed(ctx())).rejects.toThrow("GALLERY_EMBED_IMAGE_URL or GALLERY_EMBED_SECRET is not set");
    embed.isImageEmbedConfigured.mockReturnValue(true);
    s3.isS3Configured.mockReturnValue(false);
    await expect(runGalleryEmbed(ctx())).rejects.toThrow("S3 storage is not configured");
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it("selects photos with no embedding or another model, oldest first, up to batchSize", async () => {
    db.$queryRaw.mockResolvedValue([]);
    await runGalleryEmbed(ctx(7));
    const call = db.$queryRaw.mock.calls[0];
    const text = sqlText(call);
    expect(text).toContain(`"embedding" IS NULL OR "embeddingModel" IS DISTINCT FROM`);
    expect(text).toContain(`ORDER BY "createdAt" ASC`);
    expect(call).toContain("m@1");
    expect(call).toContain(7);
  });

  it("clamps batchSize to 1..100", async () => {
    db.$queryRaw.mockResolvedValue([]);
    await runGalleryEmbed(ctx(500));
    expect(db.$queryRaw.mock.calls[0]).toContain(100);
  });

  it("embeds thumb, else display copy, else original in one call, and writes each vector with the model", async () => {
    db.$queryRaw.mockResolvedValue([
      row("a", { thumbKey: "thumb-a", displayKey: "disp-a" }),
      row("b", { displayKey: "disp-b" }),
      row("c"),
    ]);
    embed.embedImages.mockResolvedValue({ model: "m@1", vectors: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
    const result = await runGalleryEmbed(ctx());
    expect(embed.embedImages).toHaveBeenCalledTimes(1);
    expect(embed.embedImages).toHaveBeenCalledWith([
      "https://s3.test/thumb-a",
      "https://s3.test/disp-b",
      "https://s3.test/orig-c",
    ]);
    expect(db.$executeRaw).toHaveBeenCalledTimes(3);
    expect(sqlText(db.$executeRaw.mock.calls[0])).toContain("::vector");
    expect(db.$executeRaw.mock.calls[0]).toContain("[1,0,0]");
    expect(db.$executeRaw.mock.calls[0]).toContain("m@1");
    expect(result).toEqual({ items: 3, failed: 0, errors: [] });
  });

  it("writes nothing and reports the batch as failed with the cause when the service call fails", async () => {
    db.$queryRaw.mockResolvedValue([row("a"), row("b")]);
    embed.embedImages.mockRejectedValue(down());
    const result = await runGalleryEmbed(ctx());
    expect(db.$executeRaw).not.toHaveBeenCalled();
    expect(result).toEqual({
      items: 0,
      failed: 1,
      errors: ["batch of 2: embedding service answered HTTP 401"],
      note: "2 photos set aside, next batch 1",
    });
  });

  it("counts a photo whose write fails and keeps writing the rest", async () => {
    db.$queryRaw.mockResolvedValue([row("a"), row("b")]);
    embed.embedImages.mockResolvedValue({ model: "m@1", vectors: [[1, 0, 0], [0, 1, 0]] });
    db.$executeRaw.mockRejectedValueOnce(new Error("db down"));
    const result = await runGalleryEmbed(ctx());
    expect(db.$executeRaw).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ items: 1, failed: 1, errors: ["photo a: db down"] });
  });

  it("sets a failed batch aside for 10 minutes and halves the next batch, then recovers", async () => {
    const t0 = new Date("2026-12-02T12:00:00Z");
    db.$queryRaw.mockResolvedValue([row("a"), row("b"), row("c"), row("d")]);
    embed.embedImages.mockRejectedValue(down());
    await runGalleryEmbed(ctx(25, t0));

    db.$queryRaw.mockResolvedValue([]);
    await runGalleryEmbed(ctx(25, new Date(t0.getTime() + 2 * 60_000)));
    const second = db.$queryRaw.mock.calls[1];
    expect(second).toContainEqual(["a", "b", "c", "d"]);
    expect(second).toContain(2);
    expect(second).not.toContain(25);

    await runGalleryEmbed(ctx(25, new Date(t0.getTime() + BATCH_FAILURE_RETRY_MS)));
    expect(db.$queryRaw.mock.calls[2]).toContainEqual([]);

    db.$queryRaw.mockResolvedValue([row("e"), row("f")]);
    embed.embedImages.mockResolvedValue({ model: "m@1", vectors: [[1, 0, 0], [0, 1, 0]] });
    await runGalleryEmbed(ctx(25, new Date(t0.getTime() + BATCH_FAILURE_RETRY_MS)));
    db.$queryRaw.mockResolvedValue([]);
    await runGalleryEmbed(ctx(25, new Date(t0.getTime() + BATCH_FAILURE_RETRY_MS)));
    expect(db.$queryRaw.mock.calls[4]).toContain(25);
  });

  it("never shrinks the batch below one", async () => {
    db.$queryRaw.mockResolvedValue([row("a")]);
    embed.embedImages.mockRejectedValue(down());
    await runGalleryEmbed(ctx());
    db.$queryRaw.mockResolvedValue([]);
    await runGalleryEmbed(ctx());
    expect(db.$queryRaw.mock.calls[1]).toContain(1);
  });

  it("skips a photo whose vector is null and sets it aside so the next batch moves on", async () => {
    db.$queryRaw.mockResolvedValue([row("a"), row("b")]);
    embed.embedImages.mockResolvedValue({ model: "m@1", vectors: [null, [0, 1, 0]] });
    const result = await runGalleryEmbed(ctx());
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
    expect(db.$executeRaw.mock.calls[0]).toContain("b");
    expect(result).toEqual({ items: 1, failed: 0, errors: [], note: "1 unreadable, set aside" });

    db.$queryRaw.mockResolvedValue([]);
    await runGalleryEmbed(ctx());
    expect(db.$queryRaw.mock.calls[1]).toContainEqual(["a"]);
  });

  it("fails the run and writes nothing when the service reports a different model than configured", async () => {
    db.$queryRaw.mockResolvedValue([row("a")]);
    embed.embedImages.mockResolvedValue({ model: "other@1", vectors: [[1, 0, 0]] });
    await expect(runGalleryEmbed(ctx())).rejects.toThrow("service model other@1 differs from GALLERY_EMBED_MODEL m@1");
    expect(db.$executeRaw).not.toHaveBeenCalled();
  });

  it("makes no service call when nothing needs embedding", async () => {
    db.$queryRaw.mockResolvedValue([]);
    expect((await runGalleryEmbed(ctx())).items).toBe(0);
    expect(embed.embedImages).not.toHaveBeenCalled();
  });
});
