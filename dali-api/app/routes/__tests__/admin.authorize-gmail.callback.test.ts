import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/app-env", () => ({ getApiBaseUrl: () => "http://api" }));
vi.mock("~/lib/env.server", () => ({ getEnv: () => ({ GMAIL_CLIENT_ID: "id", GMAIL_CLIENT_SECRET: "secret" }) }));
vi.mock("~/lib/google-oauth", () => ({
  exchangeGoogleCode: vi.fn(),
  GoogleOAuthError: class extends Error {},
}));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    user: { upsert: vi.fn() },
    gmailIntegration: { upsert: vi.fn() },
  },
}));

import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { logAuditEvent } from "~/lib/audit";
import { exchangeGoogleCode } from "~/lib/google-oauth";
import { prisma } from "~/lib/db.server";
import { loader } from "../admin.authorize-gmail.callback";

const idToken = (email: string) => `x.${Buffer.from(JSON.stringify({ email })).toString("base64url")}.y`;
const call = (state = "n.Hiring") =>
  loader({
    request: new Request(`http://x/admin/authorize-gmail/callback?code=c&state=${state}`, {
      headers: { Cookie: `__dali_gmail_oauth_state=${state}` },
    }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "core-1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(exchangeGoogleCode).mockResolvedValue({
    refresh_token: "secret-refresh-token",
    id_token: idToken("applications@dali.test"),
    scope: "a b",
  } as never);
  vi.mocked(prisma.user.upsert).mockResolvedValue({ id: "svc" } as never);
  vi.mocked(prisma.gmailIntegration.upsert).mockResolvedValue({ id: "gi-1" } as never);
});

describe("Gmail sender connect callback", () => {
  it("audits the connection with the purpose and mailbox, never the token", async () => {
    const res = await call();
    expect(res.status).toBe(302);
    expect(logAuditEvent).toHaveBeenCalledExactlyOnceWith({
      action: "email.sender.connect",
      userId: "core-1",
      targetId: "gi-1",
      metadata: { purpose: "Hiring", sendAsEmail: "applications@dali.test" },
      request: expect.any(Request),
    });
    expect(JSON.stringify(vi.mocked(logAuditEvent).mock.calls)).not.toContain("secret-refresh-token");
  });

  it("audits nothing when the state does not match, the token has no refresh token or the caller is not Core", async () => {
    await loader({
      request: new Request("http://x/cb?code=c&state=a.Hiring", { headers: { Cookie: "__dali_gmail_oauth_state=other" } }),
    });
    vi.mocked(exchangeGoogleCode).mockResolvedValue({ id_token: idToken("a@b.c") } as never);
    await call();
    vi.mocked(isCore).mockResolvedValue(false);
    await call();
    expect(logAuditEvent).not.toHaveBeenCalled();
    expect(prisma.gmailIntegration.upsert).not.toHaveBeenCalled();
  });
});
