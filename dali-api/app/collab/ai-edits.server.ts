import type * as Y from "yjs";
import { captureDoc, saveEditorsWork, saveSourcedVersion, saveVersion } from "./persistence";
import { forgetAuthor } from "./pending-authors.server";
import { BEFORE_ENHANCE_LABEL } from "./version-labels";
import type { AiEditMessage } from "./version-sources";

export const AI_EDIT_MAX_MS = 10 * 60_000;

const openEdits = new Map<string, Map<string, number>>();
const queues = new Map<string, Promise<void>>();

/** While someone's AI edit is unfinished, automatic versions wait so half of it isn't saved as their typing. */
export function aiEditOpen(documentName: string): boolean {
  const edits = openEdits.get(documentName);
  if (!edits) return false;
  for (const [userId, since] of edits) if (Date.now() - since > AI_EDIT_MAX_MS) edits.delete(userId);
  if (edits.size === 0) openEdits.delete(documentName);
  return edits.size > 0;
}

export function closeAiEdit(documentName: string, userId: string): void {
  const edits = openEdits.get(documentName);
  edits?.delete(userId);
  if (edits?.size === 0) openEdits.delete(documentName);
}

function inOrder(documentName: string, save: () => Promise<unknown>): Promise<void> {
  const next = (queues.get(documentName) ?? Promise.resolve()).then(save).then(
    () => {},
    (err) => console.error(`[collab:server] ai edit version failed doc=${documentName}`, err),
  );
  queues.set(documentName, next);
  void next.then(() => {
    if (queues.get(documentName) === next) queues.delete(documentName);
  });
  return next;
}

/** Reads the doc before its first await: the next message on the socket may already change it. */
export function handleAiEdit(documentName: string, doc: Y.Doc, userId: string, message: AiEditMessage): Promise<void> {
  if (message.step === "cancel") {
    closeAiEdit(documentName, userId);
    return Promise.resolve();
  }
  if (message.step === "start") {
    if (aiEditOpen(documentName) && openEdits.get(documentName)!.has(userId)) return Promise.resolve();
    const edits = openEdits.get(documentName) ?? new Map<string, number>();
    openEdits.set(documentName, edits.set(userId, Date.now()));
    const saved =
      message.source === "enhance" ? saveVersion(documentName, doc, BEFORE_ENHANCE_LABEL) : saveEditorsWork(documentName, doc);
    saved.catch(() => {});
    return inOrder(documentName, () => saved);
  }
  const after = captureDoc(documentName, doc);
  forgetAuthor(documentName, userId);
  return inOrder(documentName, () => saveSourcedVersion(documentName, after, userId, message.source)).finally(() =>
    closeAiEdit(documentName, userId),
  );
}
