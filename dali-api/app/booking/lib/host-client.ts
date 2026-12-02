import type { HostLinkInput, HostLinkView } from "~/booking/lib/types";
import type { FieldFailure } from "~/booking/lib/host-ui";

export type LinkResult = { ok: true; link: HostLinkView } | { ok: false; failure: FieldFailure | null };

async function send(url: string, method: string, body?: unknown): Promise<Response> {
  return fetch(url, {
    method,
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function linkResult(res: Response): Promise<LinkResult> {
  const json = (await res.json().catch(() => null)) as
    | { ok: true; link: HostLinkView }
    | { ok: false; field?: string; error?: string }
    | null;
  if (res.ok && json && json.ok) return { ok: true, link: json.link };
  const failure = json && !json.ok && json.field && json.error ? { field: json.field, error: json.error } : null;
  return { ok: false, failure };
}

export async function createLinkRequest(input: HostLinkInput): Promise<LinkResult> {
  return linkResult(await send("/api/booking-links", "POST", input));
}

export async function updateLinkRequest(id: string, input: Partial<HostLinkInput>): Promise<LinkResult> {
  return linkResult(await send(`/api/booking-links/${id}`, "PATCH", input));
}

export async function linkActionRequest(id: string, action: "duplicate" | "pause" | "resume"): Promise<LinkResult> {
  return linkResult(await send(`/api/booking-links/${id}/actions`, "POST", { action }));
}

export async function deleteLinkRequest(
  id: string,
  body: { upcoming: "keep" | "cancel"; note?: string | null },
): Promise<{ ok: true; cancelled: number } | { ok: false }> {
  const res = await send(`/api/booking-links/${id}`, "DELETE", body);
  const json = (await res.json().catch(() => null)) as { ok?: boolean; cancelled?: number } | null;
  return res.ok && json?.ok ? { ok: true, cancelled: json.cancelled ?? 0 } : { ok: false };
}

export async function cancelBookingRequest(bookingId: string, note?: string | null): Promise<{ ok: boolean }> {
  const res = await send(`/api/booking-links/bookings/${bookingId}/cancel`, "POST", { note: note ?? null });
  return { ok: res.ok };
}
