import type { Span } from "./layout";

export function epicDatesBody(span: Span): { startsAt: string; endsAt: string } {
  return { startsAt: new Date(span.startMs).toISOString(), endsAt: new Date(span.endMs).toISOString() };
}

async function post(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(json?.error ?? `Request failed: ${res.status}`);
  }
}

export function rescheduleEpic(id: string, span: Span): Promise<void> {
  return post(`/api/epics/${id}`, epicDatesBody(span));
}

export function createStory(epicId: string, title: string): Promise<void> {
  return post(`/api/epics/${epicId}/stories`, { title });
}
