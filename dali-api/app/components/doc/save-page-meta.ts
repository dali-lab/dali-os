import type { PageTypography } from "~/drive/lib/page-typography";

export type PageMetaPatch = { title?: string; iconEmoji?: string | null; coverImageUrl?: string | null };

function failureText(patch: PageMetaPatch): string {
  if (patch.title !== undefined) return "Couldn't rename. Try again.";
  if (patch.iconEmoji !== undefined) return "Couldn't change the icon. Try again.";
  return "Couldn't change the cover. Try again.";
}

type Toast = { error: (message: string) => void };

export function savePageMeta(pageId: string, patch: PageMetaPatch, toast: Toast, { keepalive = false }: { keepalive?: boolean } = {}): Promise<boolean> {
  return post(`/api/documents/${pageId}`, patch, failureText(patch), toast, keepalive);
}

export function savePageStyle(pageId: string, style: PageTypography, toast: Toast): Promise<boolean> {
  return post(`/api/pages/${pageId}/typography`, style, "Couldn't change the page style. Try again.", toast);
}

async function post(url: string, body: object, failure: string, toast: Toast, keepalive = false): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive,
    });
    if (res.ok) return true;
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    toast.error(error || failure);
  } catch {
    toast.error(failure);
  }
  return false;
}
