type ErrorBody = { error?: string; alreadyFinalized?: boolean; alreadyReleased?: boolean };
type Sent<T> = { ok: true; body: T } | { ok: false; error: string; body: ErrorBody | null };

export async function sendJson<T = unknown>(
  url: string,
  refused: string,
  { method = "POST", json }: { method?: "POST" | "DELETE"; json?: unknown } = {},
): Promise<Sent<T>> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: "include",
      ...(json !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) }),
    });
  } catch {
    return { ok: false, error: "Couldn't reach the server.", body: null };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {}
  if (res.ok) return { ok: true, body: body as T };
  const refusal = body as ErrorBody | null;
  return { ok: false, error: refusal?.error ?? refused, body: refusal };
}
