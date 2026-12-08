export const TERM_FORMS_ACTION_URL = "/api/core/term-forms";

export type TermFormActionResult<T = Record<string, unknown>> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

export async function postTermFormAction<T = Record<string, unknown>>(
  fields: Record<string, string | string[] | undefined>,
): Promise<TermFormActionResult<T>> {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (Array.isArray(value)) for (const v of value) body.append(key, v);
    else if (value !== undefined) body.set(key, value);
  }
  try {
    const res = await fetch(TERM_FORMS_ACTION_URL, { method: "POST", body, credentials: "include" });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, error: typeof json.error === "string" ? json.error : "Something went wrong." };
    return { ...(json as T), ok: true };
  } catch {
    return { ok: false, error: "Something went wrong. Try again." };
  }
}
