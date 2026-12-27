import { beforeEach, describe, expect, it, vi } from "vitest";

const { FakeAPIError, mockGetSession, findFirst } = vi.hoisted(() => {
  class FakeAPIError extends Error {
    constructor(
      readonly status: string,
      readonly body?: { message?: string },
    ) {
      super(status);
    }
  }
  return { FakeAPIError, mockGetSession: vi.fn(), findFirst: vi.fn() };
});
vi.mock("better-auth/api", () => ({ APIError: FakeAPIError, getSessionFromCtx: mockGetSession }));
vi.mock("~/lib/db.server", () => ({ prisma: { authSession: { findFirst } } }));

import {
  rejectAdminPluginRequest,
  rejectImpersonatedAuthRequest,
} from "~/lib/betterauth-impersonation-guard.server";

function httpCtx(path: string, headers: Record<string, string> = { cookie: "dali.session_token=abc" }, method = "POST") {
  return { path, request: new Request(`http://localhost/api/auth${path}`, { method, headers }) };
}

const serverCtx = (path: string) => ({ path, headers: new Headers({ cookie: "dali.session_token=abc" }) });

const ADMIN_PLUGIN_PATHS = [
  "/admin/set-role",
  "/admin/get-user",
  "/admin/create-user",
  "/admin/update-user",
  "/admin/list-users",
  "/admin/list-user-sessions",
  "/admin/ban-user",
  "/admin/unban-user",
  "/admin/impersonate-user",
  "/admin/stop-impersonating",
  "/admin/revoke-user-session",
  "/admin/revoke-user-sessions",
  "/admin/remove-user",
  "/admin/set-user-password",
  "/admin/has-permission",
];

beforeEach(() => {
  vi.clearAllMocks();
  mockGetSession.mockResolvedValue({ session: { id: "s1" }, user: { id: "u1", role: "admin" } });
});

describe("rejectAdminPluginRequest", () => {
  it.each(ADMIN_PLUGIN_PATHS)("answers not found for %s over HTTP", (path) => {
    expect(() => rejectAdminPluginRequest(httpCtx(path))).toThrow(
      expect.objectContaining({ status: "NOT_FOUND" }),
    );
  });

  it("decides before any session is read, so the caller's role cannot matter", () => {
    expect(() => rejectAdminPluginRequest(httpCtx("/admin/list-user-sessions"))).toThrow();
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("lets the app's own server-side calls through", () => {
    expect(() => rejectAdminPluginRequest(serverCtx("/admin/impersonate-user"))).not.toThrow();
    expect(() => rejectAdminPluginRequest(serverCtx("/admin/stop-impersonating"))).not.toThrow();
  });

  it("leaves every other endpoint alone", () => {
    for (const path of ["/get-session", "/sign-out", "/passkey/list-user-passkeys", "/administrator", undefined]) {
      expect(() => rejectAdminPluginRequest(httpCtx(path as string))).not.toThrow();
    }
  });
});

describe("rejectImpersonatedAuthRequest", () => {
  const impersonated = () =>
    mockGetSession.mockResolvedValue({ session: { id: "s1", impersonatedBy: "admin-1" }, user: { id: "u1" } });

  it.each([
    ["GET", "/list-sessions"],
    ["POST", "/passkey/generate-register-options"],
    ["GET", "/passkey/generate-register-options"],
    ["POST", "/passkey/verify-registration"],
    ["POST", "/passkey/delete-passkey"],
    ["POST", "/passkey/update-passkey"],
    ["POST", "/revoke-session"],
    ["POST", "/revoke-sessions"],
    ["POST", "/revoke-other-sessions"],
    ["POST", "/update-user"],
    ["POST", "/change-email"],
    ["POST", "/delete-user"],
  ])("refuses %s %s on an impersonation session", async (method, path) => {
    impersonated();
    await expect(rejectImpersonatedAuthRequest(httpCtx(path, undefined, method))).rejects.toMatchObject({
      status: "FORBIDDEN",
    });
  });

  it("refuses an impersonation session presented only as a bearer token, which the cookie lookup cannot see", async () => {
    mockGetSession.mockResolvedValue(null);
    findFirst.mockResolvedValue({ grantId: null, impersonatedBy: "admin-1" });
    await expect(
      rejectImpersonatedAuthRequest(httpCtx("/list-sessions", { authorization: "Bearer tok" }, "GET")),
    ).rejects.toMatchObject({ status: "FORBIDDEN" });
    expect(findFirst).toHaveBeenCalledWith({
      where: { token: { in: ["tok"] } },
      select: { grantId: true, impersonatedBy: true },
    });
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("serves an ordinary session presented as a bearer token", async () => {
    findFirst.mockResolvedValue({ grantId: null, impersonatedBy: null });
    await expect(
      rejectImpersonatedAuthRequest(httpCtx("/list-sessions", { authorization: "Bearer tok" }, "GET")),
    ).resolves.toBeUndefined();
  });

  it.each(["/get-session", "/sign-out"])("still serves %s", async (path) => {
    impersonated();
    await expect(rejectImpersonatedAuthRequest(httpCtx(path))).resolves.toBeUndefined();
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it("lets the app's own server-side calls through, so stop impersonating works", async () => {
    impersonated();
    await expect(rejectImpersonatedAuthRequest(serverCtx("/admin/stop-impersonating"))).resolves.toBeUndefined();
    await expect(rejectImpersonatedAuthRequest(serverCtx("/sign-out"))).resolves.toBeUndefined();
  });

  it("serves an ordinary session", async () => {
    await expect(rejectImpersonatedAuthRequest(httpCtx("/passkey/verify-registration"))).resolves.toBeUndefined();
    await expect(rejectImpersonatedAuthRequest(httpCtx("/list-sessions", undefined, "GET"))).resolves.toBeUndefined();
  });

  it("serves a signed-out caller without a session lookup", async () => {
    mockGetSession.mockResolvedValue(null);
    await expect(rejectImpersonatedAuthRequest(httpCtx("/sign-in/passkey", {}))).resolves.toBeUndefined();
    expect(mockGetSession).not.toHaveBeenCalled();
    await expect(rejectImpersonatedAuthRequest(httpCtx("/sign-in/passkey"))).resolves.toBeUndefined();
  });
});
