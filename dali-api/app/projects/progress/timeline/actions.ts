import { sendOrThrow } from "../task-client";
import type { Span } from "./layout";

export type PlanKind = "epic" | "story";

export function epicDatesBody(span: Span): { startsAt: string; endsAt: string } {
  return { startsAt: new Date(span.startMs).toISOString(), endsAt: new Date(span.endMs).toISOString() };
}

async function post(url: string, body: unknown): Promise<void> {
  await sendOrThrow(url, "POST", body);
}

async function postNew(url: string, body: unknown): Promise<string> {
  return String((await sendOrThrow(url, "POST", body)).id);
}

function itemUrl(kind: PlanKind, id: string): string {
  return kind === "epic" ? `/api/epics/${id}` : `/api/stories/${id}`;
}

type NewDates = { startsAt?: string | null; endsAt?: string | null };

/** What a drag saves. The bar can be wider than the epic's own dates, so only the dragged end counts unless that alone would not be a valid span. */
export function draggedDates(own: NewDates, span: Span, edge: "start" | "end"): NewDates {
  const drawn = epicDatesBody(span);
  if (!own.startsAt && !own.endsAt) return drawn;
  const startMs = edge === "start" ? span.startMs : own.startsAt ? Date.parse(own.startsAt) : null;
  const endMs = edge === "end" ? span.endMs : own.endsAt ? Date.parse(own.endsAt) : null;
  if (startMs !== null && endMs !== null && endMs <= startMs) return drawn;
  return edge === "start" ? { startsAt: drawn.startsAt } : { endsAt: drawn.endsAt };
}

export function rescheduleEpic(id: string, dates: NewDates): Promise<void> {
  return post(`/api/epics/${id}`, dates);
}

export function createStory(epicId: string, title: string, fields: NewDates & { notes?: string } = {}): Promise<string> {
  return postNew(`/api/epics/${epicId}/stories`, { title, ...fields });
}

export function createEpic(projectId: string, title: string, fields: NewDates & { description?: string } = {}): Promise<string> {
  return postNew(`/api/projects/${projectId}/epics`, { title, ...fields });
}

export function renameItem(kind: PlanKind, id: string, title: string): Promise<void> {
  return post(itemUrl(kind, id), { title });
}

export function setArchived(kind: PlanKind, id: string, archived: boolean): Promise<void> {
  return post(itemUrl(kind, id), { archived });
}

export async function deleteItem(kind: PlanKind, id: string): Promise<void> {
  await sendOrThrow(itemUrl(kind, id), "DELETE");
}

export function moveStoryToEpic(storyId: string, epicId: string): Promise<void> {
  return post(`/api/stories/${storyId}`, { epicId });
}

export function reorderEpics(projectId: string, epicIds: string[]): Promise<void> {
  return post(`/api/projects/${projectId}/epics/reorder`, { epicIds });
}

export function reorderStories(epicId: string, ids: string[]): Promise<void> {
  return post(`/api/epics/${epicId}/stories/reorder`, { ids });
}

export function movedOrder(order: readonly string[], visible: readonly string[], id: string, dir: -1 | 1): string[] | null {
  const at = visible.indexOf(id);
  const neighbor = visible[at + dir];
  if (at < 0 || !neighbor) return null;
  const rest = order.filter((x) => x !== id);
  const anchor = rest.indexOf(neighbor);
  if (anchor < 0) return null;
  rest.splice(dir === -1 ? anchor : anchor + 1, 0, id);
  return rest;
}

export function setMilestoneCheck(projectId: string, itemId: string, done: boolean): Promise<void> {
  return post(`/api/projects/${projectId}/milestone-checks`, { itemId, done });
}
