import { prisma } from "~/lib/db.server";
import { vectorLiteral } from "~/lib/gallery-embed.server";
import type { GalleryViewer } from "./gallery-base.server";
import { GALLERY_VECTOR_CANDIDATES, type SimilarCandidate } from "./gallery";

// $queryRawUnsafe with numbered placeholders: the string holds only fragments
// written here, and every value travels as a parameter.
export function visibility(viewer: GalleryViewer, params: unknown[], alias = "p") {
  if (viewer.core) return "";
  params.push(viewer.id);
  const me = `$${params.length}`;
  return ` AND (${alias}."hiddenAt" IS NULL OR ${alias}."authorId" = ${me})` +
    ` AND NOT EXISTS (SELECT 1 FROM "GalleryReport" r WHERE r."postId" = ${alias}."id" AND r."reporterId" = ${me})`;
}

const parseVector = (text: string) => text.slice(1, -1).split(",").map(Number);

type NearRow = { id: string; authorId: string; albumId: string | null; sim: number; vec: string };

const toCandidate = (r: NearRow): SimilarCandidate => ({
  id: r.id,
  authorId: r.authorId,
  albumId: r.albumId,
  sim: Number(r.sim),
  vec: parseVector(r.vec),
});

/** The posts nearest a post's own embedding, or null when that post has none from the current model. */
export async function nearestToPost(
  viewer: GalleryViewer,
  postId: string,
  model: string,
): Promise<SimilarCandidate[] | null> {
  const params: unknown[] = [postId, model];
  const hidden = visibility(viewer, params);
  const rows = await prisma.$queryRawUnsafe<NearRow[]>(
    `WITH target AS (
       SELECT "embedding" FROM "GalleryPost"
       WHERE "id" = $1 AND "embedding" IS NOT NULL AND "embeddingModel" = $2
     )
     SELECT p."id", p."authorId", p."albumId", 1 - (p."embedding" <=> t."embedding") AS sim, p."embedding"::text AS vec
     FROM "GalleryPost" p, target t
     WHERE p."id" <> $1 AND p."embedding" IS NOT NULL AND p."embeddingModel" = $2${hidden}
     ORDER BY p."embedding" <=> t."embedding", p."id"
     LIMIT ${GALLERY_VECTOR_CANDIDATES}`,
    ...params,
  );
  return rows.length === 0 ? null : rows.map(toCandidate);
}

export type VectorScope = {
  by: string | null;
  album: string | null;
  term: { from: Date; to: Date | null } | null;
};

/** The posts nearest a text query's vector, narrowed the way the feed's filters narrow. */
export async function nearestToQuery(
  viewer: GalleryViewer,
  queryVector: number[],
  model: string,
  scope: VectorScope,
): Promise<{ id: string; sim: number }[]> {
  const params: unknown[] = [vectorLiteral(queryVector), model];
  let where = `p."embedding" IS NOT NULL AND p."embeddingModel" = $2`;
  where += visibility(viewer, params);
  if (scope.by) {
    params.push(scope.by);
    where += ` AND p."authorId" = $${params.length}`;
  }
  if (scope.album) {
    params.push(scope.album);
    where += ` AND p."albumId" = $${params.length}`;
  }
  if (scope.term) {
    params.push(scope.term.from);
    where += ` AND p."feedAt" >= $${params.length}`;
    if (scope.term.to) {
      params.push(scope.term.to);
      where += ` AND p."feedAt" < $${params.length}`;
    }
  }
  const rows = await prisma.$queryRawUnsafe<{ id: string; sim: number }[]>(
    `SELECT p."id", 1 - (p."embedding" <=> $1::vector) AS sim
     FROM "GalleryPost" p
     WHERE ${where}
     ORDER BY p."embedding" <=> $1::vector, p."id"
     LIMIT ${GALLERY_VECTOR_CANDIDATES}`,
    ...params,
  );
  return rows.map((r) => ({ id: r.id, sim: Number(r.sim) }));
}
