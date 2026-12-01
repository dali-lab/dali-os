export type InvitePreviewResponse = {
  eligible: number;
  personal: number;
  dartmouthOnly: number;
  noAddress: number;
  alreadyInvited: number;
  toSend: number;
  skippedNotInvitable: number;
  subject: string | null;
  bodyText: string | null;
};

export type InviteChunkResponse = {
  queued: number;
  noAddress: number;
  dartmouthOnlySkipped: number;
  alreadyInvited: number;
  notInvitable: number;
};

export type NewLinksResponse = { queued: number; cooldown: number; notEligible: number };

export const INVITE_CLIENT_CHUNK = 100;

export function chunkIds<T>(ids: readonly T[], size = INVITE_CLIENT_CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

export async function postRosterAction<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/alumni-roster", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "Something went wrong. Try again.");
  return json;
}

export function sumChunks(chunks: readonly InviteChunkResponse[]): InviteChunkResponse {
  return chunks.reduce(
    (acc, c) => ({
      queued: acc.queued + c.queued,
      noAddress: acc.noAddress + c.noAddress,
      dartmouthOnlySkipped: acc.dartmouthOnlySkipped + c.dartmouthOnlySkipped,
      alreadyInvited: acc.alreadyInvited + c.alreadyInvited,
      notInvitable: acc.notInvitable + c.notInvitable,
    }),
    { queued: 0, noAddress: 0, dartmouthOnlySkipped: 0, alreadyInvited: 0, notInvitable: 0 },
  );
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
