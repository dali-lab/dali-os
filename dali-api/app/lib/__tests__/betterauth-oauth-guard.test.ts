import { beforeEach, describe, expect, it, vi } from "vitest";

const { FakeAPIError, getSessionFromCtx, findFirst } = vi.hoisted(() => {
  class FakeAPIError extends Error {
    constructor(readonly status: string) {
      super(status);
    }
  }
  return { FakeAPIError, getSessionFromCtx: vi.fn(), findFirst: vi.fn() };
});
vi.mock("better-auth/api", () => ({ APIError: FakeAPIError, getSessionFromCtx }));
vi.mock("~/lib/db.server", () => ({ prisma: { authSession: { findFirst } } }));

import { rejectOAuthGrantAuthRequest } from "~/lib/betterauth-oauth-guard.server";

const httpCtx = (path: string, headers: Record<string, string>, method = "GET") => ({
  path,
  request: new Request(`http://localhost/api/auth${path}`, { method, headers }),
});

beforeEach(() => {
  vi.resetAllMocks();
  findFirst.mockResolvedValue(null);
  getSessionFromCtx.mockResolvedValue(null);
});

describe("rejectOAuthGrantAuthRequest", () => {
  it.each([
    ["GET", "/get-session"],
    ["GET", "/list-sessions"],
    ["POST", "/revoke-other-sessions"],
    ["POST", "/passkey/generate-register-options"],
    ["POST", "/update-user"],
    ["POST", "/sign-out"],
  ])("refuses %s %s for an OAuth client's bearer token", async (method, path) => {
    findFirst.mockResolvedValue({ grantId: "g1", impersonatedBy: null });
    await expect(
      rejectOAuthGrantAuthRequest(httpCtx(path, { authorization: "Bearer oauth-tok" }, method)),
    ).rejects.toMatchObject({ status: "UNAUTHORIZED" });
    expect(findFirst).toHaveBeenCalledWith({
      where: { token: { in: ["oauth-tok"] } },
      select: { grantId: true, impersonatedBy: true },
    });
  });

  it("looks up a signed bearer by the token before its signature", async () => {
    findFirst.mockResolvedValue({ grantId: "g1", impersonatedBy: null });
    await expect(
      rejectOAuthGrantAuthRequest(httpCtx("/list-sessions", { authorization: "bearer oauth-tok.c2ln%3D" })),
    ).rejects.toMatchObject({ status: "UNAUTHORIZED" });
    expect(findFirst.mock.calls[0][0].where.token.in).toEqual(["oauth-tok.c2ln%3D", "oauth-tok.c2ln=", "oauth-tok"]);
  });

  it("refuses an OAuth client's session presented as a cookie", async () => {
    getSessionFromCtx.mockResolvedValue({ session: { id: "s1", grantId: "g1" }, user: { id: "u1" } });
    await expect(
      rejectOAuthGrantAuthRequest(httpCtx("/list-sessions", { cookie: "dali.session_token=x.y" })),
    ).rejects.toMatchObject({ status: "UNAUTHORIZED" });
  });

  it("serves a desktop or mobile bearer and a browser cookie that carry no grant", async () => {
    getSessionFromCtx.mockResolvedValue({ session: { id: "s1", grantId: null }, user: { id: "u1" } });
    findFirst.mockResolvedValue({ grantId: null, impersonatedBy: null });
    await expect(
      rejectOAuthGrantAuthRequest(httpCtx("/get-session", { authorization: "Bearer desktop-tok" })),
    ).resolves.toBeUndefined();
    await expect(
      rejectOAuthGrantAuthRequest(httpCtx("/list-sessions", { cookie: "dali.session_token=x.y" })),
    ).resolves.toBeUndefined();
  });

  it("serves a signed-out caller without any lookup", async () => {
    await expect(rejectOAuthGrantAuthRequest(httpCtx("/sign-in/email-otp", {}, "POST"))).resolves.toBeUndefined();
    expect(findFirst).not.toHaveBeenCalled();
    expect(getSessionFromCtx).not.toHaveBeenCalled();
  });

  it("lets the app's own server-side calls through, so /mcp can still read the session", async () => {
    findFirst.mockResolvedValue({ grantId: "g1", impersonatedBy: null });
    await expect(
      rejectOAuthGrantAuthRequest({ path: "/get-session", headers: new Headers({ authorization: "Bearer oauth-tok" }) }),
    ).resolves.toBeUndefined();
    expect(findFirst).not.toHaveBeenCalled();
  });
});
