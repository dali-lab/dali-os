import { sendOrThrow } from "../task-client";
import type { Span } from "./layout";

export function epicDatesBody(span: Span): { startsAt: string; endsAt: string } {
  return { startsAt: new Date(span.startMs).toISOString(), endsAt: new Date(span.endMs).toISOString() };
}

async function post(url: string, body: unknown): Promise<void> {
  await sendOrThrow(url, "POST", body);
}

export function rescheduleEpic(id: string, span: Span): Promise<void> {
  return post(`/api/epics/${id}`, epicDatesBody(span));
}

export function createStory(epicId: string, title: string): Promise<void> {
  return post(`/api/epics/${epicId}/stories`, { title });
}

export function setMilestoneCheck(projectId: string, itemId: string, done: boolean): Promise<void> {
  return post(`/api/projects/${projectId}/milestone-checks`, { itemId, done });
}
