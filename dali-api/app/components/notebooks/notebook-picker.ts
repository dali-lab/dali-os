import { formatDateShort } from "~/lib/display";

export type PickedNotebook = {
  id: string;
  title: string;
  path: string;
  workspaceType: string;
  workspaceId: string | null;
  /** The folder the notebook sits in; null at the top of its workspace. */
  parentPageId: string | null;
  who?: NotebookWho;
};

export type NotebookWho = "lab" | "project" | "core" | "invited";

export type NotebookRow = PickedNotebook & {
  tabCount: number;
  lastNoteAt: string | null;
  suggested: boolean;
  who?: NotebookWho;
};

export type NotebookListState = { rows: NotebookRow[]; status: "loading" | "ready" | "error" };

export type NotebookListContext = {
  projectId?: string | null;
  meetingId?: string | null;
  space?: { workspaceType: string; workspaceId: string | null } | null;
  /** Only notebooks the viewer could also share, the ones a meeting may point at. */
  fileable?: boolean;
};

export async function fetchNotebookRows(query: string, ctx: NotebookListContext): Promise<NotebookRow[]> {
  const qs = notebookQueryString(query, ctx);
  const res = await fetch(`/api/notebooks${qs ? `?${qs}` : ""}`, { credentials: "include" });
  if (!res.ok) throw new Error("Request failed");
  return ((await res.json()) as { notebooks: NotebookRow[] }).notebooks;
}

export function notebookQueryString(q: string, ctx: NotebookListContext): string {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (ctx.projectId) params.set("projectId", ctx.projectId);
  if (ctx.meetingId) params.set("meetingId", ctx.meetingId);
  if (ctx.fileable) params.set("fileable", "1");
  if (ctx.space) {
    params.set("workspaceType", ctx.space.workspaceType);
    if (ctx.space.workspaceId) params.set("workspaceId", ctx.space.workspaceId);
  }
  return params.toString();
}

const WHO_LABEL: Record<NotebookWho, string> = {
  lab: "Everyone in the lab can open it",
  project: "The project team can open it",
  core: "Core can open it",
  invited: "Only people it is shared with can open it",
};

export function notebookWhoLabel(who: NotebookWho | undefined): string | null {
  return who ? WHO_LABEL[who] : null;
}

export const AUDIENCE_CHANGE_TITLE = "Who can open it changes";

const WHO_AFTER: Record<NotebookWho, (name: string) => string> = {
  lab: (name) => `Everyone in the lab will be able to open “${name}”.`,
  project: (name) => `The project team will be able to open “${name}”.`,
  core: (name) => `Only Core will be able to open “${name}”.`,
  invited: (name) => `Only the people the notebook is shared with will be able to open “${name}”.`,
};

export function audienceChangeBody(to: NotebookWho, name: string): string {
  return WHO_AFTER[to](name);
}

type Place = { workspaceType: string; workspaceId: string | null; who?: NotebookWho };

/** The audience a move would change: another project, another kind of space, or another lab-wide/restricted setting. */
export function audienceChanges(from: Place, to: Place): boolean {
  if (from.workspaceType === "Project" || to.workspaceType === "Project") {
    return from.workspaceType !== to.workspaceType || from.workspaceId !== to.workspaceId;
  }
  if (from.workspaceType !== to.workspaceType) return true;
  return from.who !== undefined && to.who !== undefined && from.who !== to.who;
}

/** "3 notes · last Oct 9, 2026"; just the count for a notebook with no dated note. */
export function notebookStats(row: { tabCount: number; lastNoteAt: string | null }): string {
  const notes = `${row.tabCount} ${row.tabCount === 1 ? "note" : "notes"}`;
  return row.lastNoteAt ? `${notes} · last ${formatDateShort(row.lastNoteAt)}` : notes;
}
