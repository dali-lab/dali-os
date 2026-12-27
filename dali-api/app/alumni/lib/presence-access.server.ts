import { requireAuth, requireLabMemberSession, type AuthSuccess } from "~/lib/auth";

export const MEMBER_CHECK_MS = 60_000;
const SWEEP_AT = 1000;

const memberUntil = new Map<string, number>();

// The session is checked on every heartbeat; the DALIMember lookup at most once a minute per user.
export async function requirePresenceSession(
  request: Request,
  now = Date.now(),
): Promise<{ ok: true; auth: AuthSuccess } | { ok: false; response: Response }> {
  const auth = await requireAuth(request);
  if (!auth.ok) return { ok: false, response: auth.response };
  if ((memberUntil.get(auth.user.sub) ?? 0) > now) return { ok: true, auth };
  const session = await requireLabMemberSession(request);
  if (!session.ok) {
    memberUntil.delete(auth.user.sub);
    return session;
  }
  if (memberUntil.size >= SWEEP_AT) {
    for (const [id, until] of memberUntil) if (until <= now) memberUntil.delete(id);
  }
  memberUntil.set(auth.user.sub, now + MEMBER_CHECK_MS);
  return session;
}

export function resetPresenceAccess() {
  memberUntil.clear();
}
