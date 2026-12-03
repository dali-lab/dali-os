import { describe, expect, it, vi } from "vitest";

const embed = vi.hoisted(() => ({ embedImages: vi.fn() }));

vi.mock("~/lib/s3.server", () => ({ isS3Configured: () => true, getDownloadUrl: vi.fn(async (key: string) => `https://s3.test/${key}`) }));
vi.mock("~/lib/gallery-embed.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/gallery-embed.server")>()),
  isImageEmbedConfigured: () => true,
  embedImages: embed.embedImages,
}));

import { prisma } from "~/lib/db.server";
import { GALLERY_EMBED_DIMS, currentEmbedModel, vectorLiteral } from "~/lib/gallery-embed.server";
import { runGalleryEmbed } from "~/jobs/gallery-embed.server";
import { makeUser } from "../../../../integration/factories-misc";
import { nearestToPost, nearestToQuery } from "../gallery-vector.server";

const MODEL = "test@1";
const unit = (axis: number, tilt = 0) => {
  const v = Array.from({ length: GALLERY_EMBED_DIMS }, () => 0);
  v[axis] = 1;
  v[(axis + 1) % GALLERY_EMBED_DIMS] = tilt;
  return v;
};

let n = 0;
async function makePost(authorId: string, vector: number[] | null, over: { hiddenAt?: Date | null; model?: string } = {}) {
  n += 1;
  const at = new Date(Date.UTC(2026, 10, 17, 12, 0, n));
  const post = await prisma.galleryPost.create({
    data: {
      authorId,
      imageKey: `uploads/gallery/${authorId}/photo-${n}.jpg`,
      width: 400,
      height: 300,
      color: "#808080",
      hiddenAt: over.hiddenAt ?? null,
      feedAt: at,
      createdAt: at,
    },
  });
  if (vector) {
    await prisma.$executeRaw`
      UPDATE "GalleryPost" SET "embedding" = ${vectorLiteral(vector)}::vector, "embeddingModel" = ${over.model ?? MODEL}
      WHERE "id" = ${post.id}`;
  }
  return post;
}

describe("gallery vector queries", () => {
  it("ranks by cosine similarity and excludes the post itself, other models and unembedded posts", async () => {
    const author = await makeUser();
    const viewer = { id: author.id, core: false, name: "Viewer" };
    const target = await makePost(author.id, unit(0));
    const near = await makePost(author.id, unit(0, 0.2));
    const far = await makePost(author.id, unit(5));
    await makePost(author.id, unit(0, 0.1), { model: "old@0" });
    await makePost(author.id, null);

    const hits = await nearestToPost(viewer, target.id, MODEL);
    expect(hits?.map((h) => h.id)).toEqual([near.id, far.id]);
    expect(hits![0].sim).toBeGreaterThan(0.95);
    expect(hits![1].sim).toBeCloseTo(0, 5);
    expect(hits![0].vec).toHaveLength(GALLERY_EMBED_DIMS);
    expect(await nearestToPost(viewer, "missing", MODEL)).toBeNull();
  });

  it("hides hidden posts from a member unless they are the member's own, and shows them to Core", async () => {
    const author = await makeUser();
    const member = await makeUser();
    const core = await makeUser();
    const target = await makePost(author.id, unit(0));
    const visible = await makePost(author.id, unit(0, 0.1));
    const hiddenOther = await makePost(author.id, unit(0, 0.2), { hiddenAt: new Date() });
    const hiddenOwn = await makePost(member.id, unit(0, 0.3), { hiddenAt: new Date() });

    const ids = async (viewer: { id: string; core: boolean }) =>
      (await nearestToPost({ ...viewer, name: "V" }, target.id, MODEL))!.map((h) => h.id);
    expect(await ids({ id: member.id, core: false })).toEqual([visible.id, hiddenOwn.id]);
    expect(await ids({ id: core.id, core: true })).toEqual([visible.id, hiddenOther.id, hiddenOwn.id]);

    const scope = { mine: false, by: null, album: null };
    const queryIds = async (viewer: { id: string; core: boolean }) =>
      (await nearestToQuery({ ...viewer, name: "V" }, unit(0), MODEL, scope)).map((h) => h.id);
    expect(await queryIds({ id: member.id, core: false })).toEqual([target.id, visible.id, hiddenOwn.id]);
    expect(await queryIds({ id: core.id, core: true })).toEqual([target.id, visible.id, hiddenOther.id, hiddenOwn.id]);
  });

  it("narrows a text query by mine, author and album", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const album = await prisma.galleryAlbum.create({ data: { title: "Trip", createdById: a.id } });
    const pa = await makePost(a.id, unit(0));
    const pb = await makePost(b.id, unit(0, 0.1));
    await prisma.galleryPost.update({ where: { id: pb.id }, data: { albumId: album.id } });
    const viewer = { id: a.id, core: false, name: "A" };

    const run = async (scope: { mine: boolean; by: string | null; album: string | null }) =>
      (await nearestToQuery(viewer, unit(0), MODEL, scope)).map((h) => h.id);
    expect(await run({ mine: true, by: null, album: null })).toEqual([pa.id]);
    expect(await run({ mine: false, by: b.id, album: null })).toEqual([pb.id]);
    expect(await run({ mine: false, by: null, album: album.id })).toEqual([pb.id]);
  });
});

describe("gallery embed job", () => {
  it("writes the vector and model through the UPDATE and skips photos already embedded", async () => {
    const author = await makeUser();
    const model = currentEmbedModel();
    const fresh = await makePost(author.id, null);
    const done = await makePost(author.id, unit(3), { model });
    embed.embedImages.mockResolvedValue({ model, vectors: [unit(7)] });

    const result = await runGalleryEmbed({
      now: new Date("2026-12-02T12:00:00Z"),
      lastSuccessAt: null,
      settings: { batchSize: 25 },
    });
    expect(result).toEqual({ items: 1 });
    expect(embed.embedImages).toHaveBeenCalledWith([`https://s3.test/uploads/gallery/${author.id}/photo-${n - 1}.jpg`]);

    const rows = await prisma.$queryRaw<{ id: string; embeddingModel: string; vec: string }[]>`
      SELECT "id", "embeddingModel", "embedding"::text AS vec FROM "GalleryPost" WHERE "id" IN (${fresh.id}, ${done.id})`;
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(fresh.id)?.embeddingModel).toBe(model);
    expect(byId.get(fresh.id)!.vec.slice(1, -1).split(",").map(Number)[7]).toBe(1);
    expect(byId.get(done.id)!.vec.slice(1, -1).split(",").map(Number)[3]).toBe(1);
  });
});
