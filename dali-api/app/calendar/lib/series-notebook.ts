// The series' default notebook: when a note filed elsewhere is worth offering
// as the new default, and the request that changes it. Pure so the rules are
// tested without a browser.

export type SeriesScope = "future" | "all";

/** True when a note landed in a notebook other than the series' current default. */
export function seriesDefaultDiffers(filedNotebookId: string | null, seriesNotebookId: string | null): boolean {
  return filedNotebookId !== null && seriesNotebookId !== null && filedNotebookId !== seriesNotebookId;
}

type Fetch = (input: string, init?: RequestInit) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

export type SeriesNotebookResult = { ok: boolean; moved: number; skipped: number; error?: string };

/** Point the series at a notebook (or none). "future" only changes where later
 *  occurrences file; "all" also moves the notes already taken. */
export async function setSeriesNotebookRequest(
  meetingId: string,
  notebookId: string | null,
  scope: SeriesScope,
  doFetch: Fetch = (input, init) => fetch(input, init),
): Promise<SeriesNotebookResult> {
  const res = await doFetch(`/api/scheduled-meetings/${meetingId}/notebook`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ notebookId, scope }),
  });
  const json = (await res.json().catch(() => ({}))) as { moved?: number; skipped?: number; error?: string };
  if (!res.ok) return { ok: false, moved: 0, skipped: 0, error: json.error ?? "Couldn't change the notebook" };
  return { ok: true, moved: json.moved ?? 0, skipped: json.skipped ?? 0 };
}

export const SERIES_CHANGE_CONFIRM = {
  title: "Change this meeting's notebook?",
  description: "Notes already taken stay where they are.",
  confirmLabel: "Change",
} as const;

export const SERIES_UNSET_CONFIRM = {
  title: "Stop filing this meeting in a notebook?",
  description: "Notes already taken stay in it. Later meetings file by their usual rules.",
  confirmLabel: "Unset",
} as const;

/** What the organizer did to the series' notebook by hand: picked another (`notebookId`), cleared it (`null`), or nothing (`undefined`). */
export function changedSeriesNotebook(
  place: { kind: "existing"; notebook: { id: string } } | { kind: "new" } | null,
  auto: boolean,
  currentId: string | null,
): { notebookId: string | null } | undefined {
  if (auto) return undefined;
  if (!place) return currentId ? { notebookId: null } : undefined;
  if (place.kind !== "existing" || place.notebook.id === currentId) return undefined;
  return { notebookId: place.notebook.id };
}
