import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/betterauth.server", () => ({ auth: { api: { signOut: vi.fn() } } }));
vi.mock("~/lib/impersonation-restore.server", () => ({
  clearAdminSessionCookieHeader: vi.fn(async () => "dali.admin_session=; Max-Age=0"),
}));

import { auth } from "~/lib/betterauth.server";
import { action, loader } from "~/routes/logout";

const run = () =>
  action({ request: new Request("http://localhost/logout", { method: "POST" }) } as never) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(auth.api.signOut).mockResolvedValue({ headers: new Headers({ "set-cookie": "dali.session_token=; Max-Age=0" }) } as never);
});

describe("POST /logout", () => {
  it("clears admin_session so signing out mid-impersonation can't restore the admin", async () => {
    const res = await run();
    expect(res.headers.get("Location")).toBe("/login");
    expect(res.headers.getSetCookie()).toEqual(
      expect.arrayContaining(["dali.session_token=; Max-Age=0", "dali.admin_session=; Max-Age=0"]),
    );
  });

  it("still clears admin_session when the BetterAuth sign-out fails", async () => {
    vi.mocked(auth.api.signOut).mockRejectedValue(new Error("down"));
    const res = await run();
    expect(res.headers.getSetCookie()).toContain("dali.admin_session=; Max-Age=0");
  });
});

describe("GET /logout", () => {
  const get = (headers: Record<string, string>) =>
    loader({ request: new Request("http://localhost/logout", { headers }) } as never);

  it("does not sign out a cookie session", async () => {
    expect(await get({ cookie: "dali.session_token=abc" })).toBeNull();
    expect(auth.api.signOut).not.toHaveBeenCalled();
  });

  it("signs out a bearer client even when the platform attaches a cookie too", async () => {
    const res = (await get({ cookie: "dali.session_token=abc", authorization: "Bearer tok" })) as Response;
    expect(res.status).toBe(302);
    expect(auth.api.signOut).toHaveBeenCalledTimes(1);
  });

  it("does not sign out a request with no credentials", async () => {
    expect(await get({})).toBeNull();
    expect(auth.api.signOut).not.toHaveBeenCalled();
  });

  it("still signs out a bearer-only client", async () => {
    const res = (await get({ authorization: "Bearer tok" })) as Response;
    expect(res.status).toBe(302);
    expect(auth.api.signOut).toHaveBeenCalledTimes(1);
  });
});
