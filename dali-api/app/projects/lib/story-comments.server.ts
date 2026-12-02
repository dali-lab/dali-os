import { resolvePhotoUrl } from "~/lib/photo";
import { TASK_COMMENT_BODY_MAX } from "./task-comments.server";

export const STORY_COMMENT_SELECT = {
  id: true,
  body: true,
  createdAt: true,
  author: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
} as const;

export async function shapeStoryComment(row: {
  id: string;
  body: string;
  createdAt: Date;
  author: { id: string; firstName: string; lastName: string; photoUrl: string | null };
}) {
  return {
    id: row.id,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    author: {
      id: row.author.id,
      name: `${row.author.firstName} ${row.author.lastName}`.trim(),
      photoUrl: await resolvePhotoUrl(row.author.photoUrl),
    },
  };
}

export function parseCommentBody(
  raw: unknown,
): { ok: true; body: string } | { ok: false; error: string } {
  const text =
    raw && typeof raw === "object" && typeof (raw as { body?: unknown }).body === "string"
      ? (raw as { body: string }).body.trim()
      : "";
  if (!text) return { ok: false, error: "Body is required" };
  if (text.length > TASK_COMMENT_BODY_MAX) return { ok: false, error: "Comment is too long" };
  return { ok: true, body: text };
}
