export async function postOutreachAction<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/alumni-outreach", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "Something went wrong. Try again.");
  return json;
}

export type EmailDraft = {
  subject: string;
  body: string;
  address: string | null;
  dartmouthOnly: boolean;
  alumName: string;
};

export type EmailSendResponse = {
  results: { taskId: string; ok: boolean; error?: string }[];
  sent: number;
  failed: number;
};

export type AddAlumsResponse = { created: number; skipped: number; failed: number; taskIds: string[] };

export function addAlumsSummary(r: Pick<AddAlumsResponse, "created" | "skipped" | "failed">): string {
  const parts = [`Added ${r.created} ${r.created === 1 ? "alum" : "alumni"}.`];
  if (r.skipped > 0) parts.push(`${r.skipped} already had a card for that role.`);
  if (r.failed > 0) parts.push(`${r.failed} could not be added.`);
  return parts.join(" ");
}

export function newComposeId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `c${Date.now()}${Math.random().toString(36).slice(2)}`;
}
