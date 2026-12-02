import type {
  BookingErrorCode,
  HoldRequest,
  HoldResponse,
  ManageView,
  SlotsResponse,
  VerifyResponse,
} from "~/booking/lib/types";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  try {
    const res = await fetch(url, init);
    return (await res.json()) as T;
  } catch {
    return { ok: false, error: "invalid" } as T;
  }
}

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export type SlotsResult = (SlotsResponse & { ok?: undefined }) | { ok: false; error: BookingErrorCode };

export const fetchSlots = (base: string, from: Date, to: Date, durationMin?: number) => {
  const q = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
  if (durationMin) q.set("durationMin", String(durationMin));
  return call<SlotsResult>(`${base}/slots?${q.toString()}`);
};

export const holdSlot = (base: string, body: HoldRequest) => call<HoldResponse>(`${base}/hold`, post(body));
export const verifyCode = (base: string, bookingId: string, code: string) =>
  call<VerifyResponse>(`${base}/verify`, post({ bookingId, code }));
export const resendCode = (base: string, bookingId: string) =>
  call<{ ok: boolean; error?: BookingErrorCode }>(`${base}/resend`, post({ bookingId }));

export type ManageResult = { ok: true; booking: ManageView } | { ok: false; error: BookingErrorCode };
export const rescheduleBooking = (token: string, start: string) =>
  call<ManageResult>(`/api/book/manage/${token}`, post({ action: "reschedule", start }));
export const cancelBooking = (token: string, note: string) =>
  call<ManageResult>(`/api/book/manage/${token}`, post({ action: "cancel", note: note.trim() || null }));
