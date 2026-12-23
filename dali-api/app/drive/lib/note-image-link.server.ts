import { createHmac, timingSafeEqual } from "node:crypto";
import { notePreviewVersion, renderNotePreview } from "~/drive/lib/note-preview-image.server";
import { loadNotePreview, NOTE_PREVIEW_SELECT, type NotePreviewPage } from "~/drive/lib/public-note.server";
import { prisma } from "~/lib/db.server";
import { getEnv } from "~/lib/env.server";
import { pageAudience } from "~/lib/pageAccess.server";
import { readPreviewImage } from "~/lib/preview-image/preview-image.server";

type Audience = "lab" | "core";

function sign(pageId: string, version: string, audience: Audience): string | null {
  const secret = getEnv().BETTER_AUTH_SECRET;
  if (!secret) return null;
  return createHmac("sha256", secret).update(`note-image:${pageId}:${version}:${audience}`).digest("base64url");
}

function matches(given: string, expected: string | null): boolean {
  if (!expected) return false;
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * An address that opens a note's picture without signing in. Callers decide who may be given it.
 * The picture is drawn first, so it is ready when Slack fetches it. Null for an empty note.
 */
export async function createNoteImageUrl(page: NotePreviewPage, audience: Audience, origin: string): Promise<string | null> {
  const { preview } = await loadNotePreview(page);
  if (preview.blocks.length === 0) return null;
  const version = notePreviewVersion(preview);
  const signature = sign(page.id, version, audience);
  if (!signature || !(await renderNotePreview(page.id, preview))) return null;
  return `${origin}/documents/${page.id}/preview.png?${new URLSearchParams({ v: version, s: signature })}`;
}

/** The picture behind a signed address, or null once the note's access has changed. */
export async function loadSignedNoteImage(pageId: string, version: string, signature: string): Promise<Buffer | null> {
  const page = await prisma.page.findUnique({ where: { id: pageId }, select: { ...NOTE_PREVIEW_SELECT, parent: { select: { kind: true, title: true } } } });
  const audience = page && (await pageAudience(page));
  if (!page || !audience || !matches(signature, sign(pageId, version, audience))) return null;
  const stored = await readPreviewImage("document", pageId, version);
  if (stored) return stored;
  const { preview } = await loadNotePreview(page);
  return notePreviewVersion(preview) === version ? renderNotePreview(pageId, preview) : null;
}
