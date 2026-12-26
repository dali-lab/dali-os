/**
 * Posts one of the application's actions from anywhere, such as the board's
 * dialog, where a fetcher would follow the page action's redirect away.
 */
export async function postPartnerApplicationIntent(
  applicationId: string,
  intent: string,
  fields: Record<string, string | string[] | null | undefined> = {},
): Promise<{ ok: boolean; error?: string; url?: string }> {
  const fd = new FormData();
  fd.set("intent", intent);
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || value === undefined) continue;
    if (Array.isArray(value)) value.forEach((v) => fd.append(key, v));
    else fd.set(key, value);
  }
  let res: Response;
  try {
    res = await fetch(`/api/partner-applications/${applicationId}`, {
      method: "POST",
      credentials: "include",
      body: fd,
    });
  } catch {
    return { ok: false, error: "Network error. Couldn't reach the server." };
  }
  const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; url?: string } | null;
  if (!res.ok || !body?.ok) return { ok: false, error: body?.error ?? `Request failed: ${res.status}` };
  return { ok: true, url: body.url };
}
