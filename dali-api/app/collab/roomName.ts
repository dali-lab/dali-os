/**
 * Naming for collaborative rooms. Used by both the client (PresenceProvider,
 * DocEditor collab wiring) and the server (persistence) so the prefix and
 * shape stay in sync.
 *
 * Naming conventions:
 *   review:{reviewId}:feedback
 *   review:{reviewId}:rejectionRationale
 *   interview:{interviewId}:notes
 *   interview:{interviewId}:recommendation
 *   doc:{pageId}:body                  FreeForm Page bodies (DocumentEditor)
 *   blogPost:{postId}:body             a blog post body (synced to contentJson)
 *   resources:{pageId}:body            a Resources domain page (synced to contentJson)
 *   projectAbout:{projectId}:body      a project's About (synced to Project.description as Markdown)
 *   presence:{pageId}                  ephemeral, no persistence
 *   signing:{documentId}:draft         SigningDocument body — prose (BlockNote)
 *   form:{formId}:draft                Form question list — structured Y.Array
 *   rubric:{rubricId}:draft            Rubric criteria list — structured Y.Array
 *   slides:{pageId}:deck               Slide deck — structured Y.Map
 */

export const PRESENCE_ROOM_PREFIX = "presence:";

/** An interview's notes, shared by its interviewers (and recorded into). */
export function interviewNotesRoomName(interviewId: string): string {
  return `interview:${interviewId}:notes`;
}

/** A blog post body. Registry-backed (COLLAB_SOURCES.blogPost). */
export function blogPostRoomName(postId: string): string {
  return `blogPost:${postId}:body`;
}

/** A project's About section. Registry-backed (COLLAB_SOURCES.projectAbout). */
export function projectAboutRoomName(projectId: string): string {
  return `projectAbout:${projectId}:body`;
}

// The collab room backing a FreeForm Page's rich-text body. Seeded pages can
// override via Page.contentDocId; everything created in-app uses this shape.
export function pageDocName(pageId: string): string {
  return `doc:${pageId}:body`;
}

export function presenceRoomName(pageId: string): string {
  return `${PRESENCE_ROOM_PREFIX}${pageId}`;
}

export function isPresenceRoom(name: string): boolean {
  return name.startsWith(PRESENCE_ROOM_PREFIX);
}

// ─── Drive editor draft rooms ────────────────────────────────────────────────

/** Prose draft room for a SigningDocument body. Rendered by DocEditor with the
 *  "agreement" feature preset. */
export function signingDraftName(documentId: string): string {
  return `signing:${documentId}:draft`;
}

/** Structured draft room for a Form's working question list (Y.Array). */
export function formDraftName(formId: string): string {
  return `form:${formId}:draft`;
}

/** Structured draft room for a Rubric's criteria list (Y.Array). */
export function rubricDraftName(rubricId: string): string {
  return `rubric:${rubricId}:draft`;
}

/** Collaborative canvas room for a Whiteboard Page (kind=Whiteboard). Stores a
 *  Y.Map of Excalidraw elements — structured, not a BlockNote fragment. Derived
 *  from the Page id (no contentDocId override). */
export function whiteboardRoomName(pageId: string): string {
  return `whiteboard:${pageId}:canvas`;
}

/** A Resources domain page body. Registry-backed (COLLAB_SOURCES.resources). */
export function resourcesRoomName(pageId: string): string {
  return `resources:${pageId}:body`;
}

/** Collaborative deck room for a Slides Page. A Y.Doc of keyed maps (see
 *  components/slides/deck/model.ts), not a BlockNote fragment. */
export function slidesRoomName(pageId: string): string {
  return `slides:${pageId}:deck`;
}
