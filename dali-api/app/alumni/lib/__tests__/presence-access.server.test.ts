import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), requireLabMemberSession: vi.fn() }));

import { requireAuth, requireLabMemberSession } from "~/lib/auth";
import { MEMBER_CHECK_MS, requirePresenceSession, resetPresenceAccess } from "../presence-access.server";

const request = () => new Request("https://os.example/api/alumni-game/presence", { method: "POST" });
const auth = (sub: string) => ({ ok: true, user: { sub }, sessionId: "s" }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  resetPresenceAccess();
  vi.mocked(requireAuth).mockResolvedValue(auth("u1"));
  vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: auth("u1") } as never);
});

describe("requirePresenceSession", () => {
  it("checks the session on every heartbeat but membership once a minute", async () => {
    const t0 = 1_000_000;
    expect((await requirePresenceSession(request(), t0)).ok).toBe(true);
    expect((await requirePresenceSession(request(), t0 + MEMBER_CHECK_MS - 1)).ok).toBe(true);
    expect(requireAuth).toHaveBeenCalledTimes(2);
    expect(requireLabMemberSession).toHaveBeenCalledTimes(1);
    await requirePresenceSession(request(), t0 + MEMBER_CHECK_MS);
    expect(requireLabMemberSession).toHaveBeenCalledTimes(2);
  });

  it("refuses a signed-out caller without checking membership, even if they were a member a moment ago", async () => {
    await requirePresenceSession(request(), 0);
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response("no", { status: 401 }), reason: "no_session" });
    const res = await requirePresenceSession(request(), 1);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.response.status).toBe(401);
    expect(requireLabMemberSession).toHaveBeenCalledTimes(1);
  });

  it("refuses a non-member every time, without remembering them", async () => {
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: false, response: new Response("no", { status: 403 }) });
    for (const now of [0, 1]) {
      const res = await requirePresenceSession(request(), now);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.response.status).toBe(403);
    }
    expect(requireLabMemberSession).toHaveBeenCalledTimes(2);
  });

  it("remembers each member separately", async () => {
    await requirePresenceSession(request(), 0);
    vi.mocked(requireAuth).mockResolvedValue(auth("u2"));
    vi.mocked(requireLabMemberSession).mockResolvedValue({ ok: true, auth: auth("u2") } as never);
    await requirePresenceSession(request(), 1);
    expect(requireLabMemberSession).toHaveBeenCalledTimes(2);
  });
});
