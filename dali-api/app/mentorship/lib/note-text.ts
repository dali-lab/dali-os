import { blocksToPlainText } from "./note-preview";

const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

export function cachedNoteText(noteId: string): string | null {
  return cache.get(noteId) ?? null;
}

/** Drops a note's preview text, so the next hover reads what was just written. */
export function forgetNoteText(noteId: string) {
  cache.delete(noteId);
  inflight.delete(noteId);
}

export function loadNoteText(noteId: string): Promise<string> {
  const cached = cache.get(noteId);
  if (cached !== undefined) return Promise.resolve(cached);
  const pending = inflight.get(noteId);
  if (pending) return pending;
  const request: Promise<string> = fetch(`/api/mentorship/notes/${noteId}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((d: { contentJson: unknown }) => {
      const text = blocksToPlainText(d.contentJson);
      if (inflight.get(noteId) === request) cache.set(noteId, text);
      return text;
    })
    .finally(() => {
      if (inflight.get(noteId) === request) inflight.delete(noteId);
    });
  request.catch(() => {});
  inflight.set(noteId, request);
  return request;
}
