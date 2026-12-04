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
import { nearestToPost, nearestToQuery, type VectorScope } from "../gallery-vector.server";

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

    const scope = { by: null, album: null, term: null };
    const queryIds = async (viewer: { id: string; core: boolean }) =>
      (await nearestToQuery({ ...viewer, name: "V" }, unit(0), MODEL, scope)).map((h) => h.id);
    expect(await queryIds({ id: member.id, core: false })).toEqual([target.id, visible.id, hiddenOwn.id]);
    expect(await queryIds({ id: core.id, core: true })).toEqual([target.id, visible.id, hiddenOther.id, hiddenOwn.id]);
  });

  it("narrows a text query by author, album and term", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const album = await prisma.galleryAlbum.create({ data: { title: "Trip", createdById: a.id } });
    const pa = await makePost(a.id, unit(0));
    const pb = await makePost(b.id, unit(0, 0.1));
    await prisma.galleryPost.update({ where: { id: pb.id }, data: { albumId: album.id } });
    const viewer = { id: a.id, core: false, name: "A" };

    const run = async (scope: VectorScope) => (await nearestToQuery(viewer, unit(0), MODEL, scope)).map((h) => h.id);
    expect(await run({ by: a.id, album: null, term: null })).toEqual([pa.id]);
    expect(await run({ by: b.id, album: null, term: null })).toEqual([pb.id]);
    expect(await run({ by: null, album: album.id, term: null })).toEqual([pb.id]);
    expect(await run({ by: null, album: null, term: { from: pb.feedAt, to: null } })).toEqual([pb.id]);
    expect(await run({ by: null, album: null, term: { from: pa.feedAt, to: pb.feedAt } })).toEqual([pa.id]);
  });

  it("leaves out posts the viewer reported, except for Core", async () => {
    const author = await makeUser();
    const reporter = await makeUser();
    const reported = await makePost(author.id, unit(0));
    const kept = await makePost(author.id, unit(0, 0.1));
    await prisma.galleryReport.create({ data: { postId: reported.id, reporterId: reporter.id } });
    const scope = { by: null, album: null, term: null };

    const ids = async (core: boolean) =>
      (await nearestToQuery({ id: reporter.id, core, name: "R" }, unit(0), MODEL, scope)).map((h) => h.id);
    expect(await ids(false)).toEqual([kept.id]);
    expect(await ids(true)).toEqual([reported.id, kept.id]);
  });
});
