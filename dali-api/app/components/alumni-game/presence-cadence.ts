export const HEARTBEAT_ACTIVE_MS = 600;
export const HEARTBEAT_QUIET_MS = 1500;
export const HEARTBEAT_HIDDEN_MS = 5000;
export const ACTIVE_WINDOW_MS = 5000;
export const HEARTBEAT_CHECK_MS = 100;

export type PresenceSnapshot = { x: number; y: number; sitting?: string; pod?: string };
export type RemoteSnapshot = PresenceSnapshot & { id: string; emote?: { id: string } };

export function heartbeatDelay({
  now,
  lastActivityAt,
  hidden,
}: {
  now: number;
  lastActivityAt: number;
  hidden: boolean;
}): number {
  if (hidden) return HEARTBEAT_HIDDEN_MS;
  return now - lastActivityAt < ACTIVE_WINDOW_MS ? HEARTBEAT_ACTIVE_MS : HEARTBEAT_QUIET_MS;
}

export function samePosition(a: PresenceSnapshot | null, b: PresenceSnapshot): boolean {
  return a !== null && a.x === b.x && a.y === b.y && a.sitting === b.sitting && a.pod === b.pod;
}

export function remotesChanged(prev: RemoteSnapshot[] | null, next: RemoteSnapshot[]): boolean {
  if (prev === null) return next.length > 0;
  if (prev.length !== next.length) return true;
  const byId = new Map(prev.map((p) => [p.id, p]));
  return next.some((p) => {
    const before = byId.get(p.id);
    return !before || !samePosition(before, p) || before.emote?.id !== p.emote?.id;
  });
}
