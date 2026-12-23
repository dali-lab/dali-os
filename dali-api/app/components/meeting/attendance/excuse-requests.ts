export type ExcuseRequestState = "Pending" | "Approved" | "Declined" | "Withdrawn";

export type OwnExcuseRequest = { id: string; reason: string; state: ExcuseRequestState };

export const EXCUSE_REASON_MAX = 280;

export const CANT_MAKE_IT_DESCRIPTION =
  "The organizer decides whether you’re excused. Everyone invited can see your reason.";

export function excuseErrorMessage(status: number, body: { error?: string; endsAt?: string; state?: string } | null): string {
  if (body?.error === "change_window_closed" && body.endsAt) {
    const day = new Date(body.endsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    return `Changes closed ${day}. Core can still change this.`;
  }
  if (body?.error === "already_decided") {
    return body.state === "Withdrawn" ? "This request was withdrawn." : "This request was already decided.";
  }
  if (status >= 400 && status < 500 && body?.error) return body.error;
  return "Couldn’t save. Try again.";
}

export async function postExcuse(
  url: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true; request: OwnExcuseRequest & { userId: string; name: string } } | { ok: false; message: string }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => null)) as
      | { request?: OwnExcuseRequest & { userId: string; name: string }; error?: string; endsAt?: string; state?: string }
      | null;
    if (res.ok && body?.request) return { ok: true, request: body.request };
    return { ok: false, message: excuseErrorMessage(res.status, body) };
  } catch {
    return { ok: false, message: "Couldn’t save. Try again." };
  }
}
