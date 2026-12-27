import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isAdmin: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/app-env", () => ({ getApiBaseUrl: () => "http://api" }));
const env: Record<string, string> = { GMAIL_CLIENT_ID: "id", GMAIL_CLIENT_SECRET: "secret", CALENDAR_TOKEN_KEY: Buffer.alloc(32, 1).toString("base64") };
vi.mock("~/lib/env.server", () => ({ getEnv: () => env }));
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
import { isAdmin } from "~/lib/roles";
import { logAuditEvent } from "~/lib/audit";
import { exchangeGoogleCode } from "~/lib/google-oauth";
import { prisma } from "~/lib/db.server";
import { decrypt } from "~/calendar/lib/calendar-crypto.server";
import { loader } from "../admin.authorize-gmail.callback";

const idToken = (email: string, email_verified = true) =>
  `x.${Buffer.from(JSON.stringify({ email, email_verified })).toString("base64url")}.y`;
const call = (state = "n.Hiring") =>
  loader({
    request: new Request(`http://x/admin/authorize-gmail/callback?code=c&state=${state}`, {
      headers: { Cookie: `__dali_gmail_oauth_state=${state}.admin-1` },
    }),
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "admin-1" } } as never);
  vi.mocked(isAdmin).mockResolvedValue(true);
  delete env.GMAIL_SENDER_ALLOWLIST;
  vi.mocked(exchangeGoogleCode).mockResolvedValue({
    refresh_token: "secret-refresh-token",
    id_token: idToken("applications@dali.dartmouth.edu"),
    scope: "a b",
  } as never);
  vi.mocked(prisma.user.upsert).mockResolvedValue({ id: "svc" } as never);
  vi.mocked(prisma.gmailIntegration.upsert).mockResolvedValue({ id: "gi-1" } as never);
});

describe("Gmail sender connect callback", () => {
  it("stores the refresh token encrypted", async () => {
    await call();
    const { create, update } = vi.mocked(prisma.gmailIntegration.upsert).mock.calls[0][0];
    for (const stored of [create.oauthTokens, update.oauthTokens as string]) {
      expect(stored).not.toContain("secret-refresh-token");
      expect(decrypt(stored)).toBe("secret-refresh-token");
    }
  });

  it("audits the connection with the purpose and mailbox, never the token", async () => {
    const res = await call();
    expect(res.status).toBe(302);
    expect(logAuditEvent).toHaveBeenCalledExactlyOnceWith({
      action: "email.sender.connect",
      userId: "admin-1",
      targetId: "gi-1",
      metadata: { purpose: "Hiring", sendAsEmail: "applications@dali.dartmouth.edu" },
      request: expect.any(Request),
    });
    expect(JSON.stringify(vi.mocked(logAuditEvent).mock.calls)).not.toContain("secret-refresh-token");
  });

  it("audits nothing when the state does not match, the token has no refresh token or the caller is not an Admin", async () => {
    await loader({
      request: new Request("http://x/cb?code=c&state=a.Hiring", { headers: { Cookie: "__dali_gmail_oauth_state=other" } }),
    });
    vi.mocked(exchangeGoogleCode).mockResolvedValue({ id_token: idToken("a@b.c") } as never);
    await call();
    vi.mocked(isAdmin).mockResolvedValue(false);
    await call();
    expect(logAuditEvent).not.toHaveBeenCalled();
    expect(prisma.gmailIntegration.upsert).not.toHaveBeenCalled();
  });

  it("redirects a caller who is not an Admin before talking to Google", async () => {
    vi.mocked(isAdmin).mockResolvedValue(false);
    const res = await call();
    expect(res.headers.get("Location")).toBe("/");
    expect(exchangeGoogleCode).not.toHaveBeenCalled();
    expect(prisma.user.upsert).not.toHaveBeenCalled();
  });

  it.each(["someone@gmail.com", "ada@dali.dartmouth.edu", "applications@dali.dartmouth.edu.evil.test"])(
    "refuses %s without storing a user or tokens",
    async (email) => {
      vi.mocked(exchangeGoogleCode).mockResolvedValue({ refresh_token: "secret-refresh-token", id_token: idToken(email) } as never);
      const res = await call("n.General");
      expect(res.headers.get("Location")).toBe("/admin/messaging/senders?gmail_error=wrong_account");
      expect(prisma.user.upsert).not.toHaveBeenCalled();
      expect(prisma.gmailIntegration.upsert).not.toHaveBeenCalled();
      expect(logAuditEvent).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ action: "email.sender.connect_refused", metadata: { purpose: "General", sendAsEmail: email } }),
      );
      expect(JSON.stringify(vi.mocked(logAuditEvent).mock.calls)).not.toContain("secret-refresh-token");
    },
  );

  it("accepts each default sender mailbox, whatever its case", async () => {
    for (const email of ["Education@dali.dartmouth.edu", "partners@dali.dartmouth.edu", "notifications@dali.dartmouth.edu"]) {
      vi.mocked(exchangeGoogleCode).mockResolvedValue({ refresh_token: "r", id_token: idToken(email) } as never);
      expect((await call()).headers.get("Location")).toContain("gmail_authorized=1");
    }
    expect(prisma.gmailIntegration.upsert).toHaveBeenCalledTimes(3);
  });

  it("uses GMAIL_SENDER_ALLOWLIST in place of the default list when it is set", async () => {
    env.GMAIL_SENDER_ALLOWLIST = " Test-Inbox@example.edu , other@example.edu";
    vi.mocked(exchangeGoogleCode).mockResolvedValue({ refresh_token: "r", id_token: idToken("test-inbox@example.edu") } as never);
    expect((await call()).headers.get("Location")).toContain("gmail_authorized=1");

    vi.mocked(prisma.gmailIntegration.upsert).mockClear();
    vi.mocked(exchangeGoogleCode).mockResolvedValue({
      refresh_token: "r",
      id_token: idToken("applications@dali.dartmouth.edu"),
    } as never);
    expect((await call()).headers.get("Location")).toContain("gmail_error=wrong_account");
    expect(prisma.gmailIntegration.upsert).not.toHaveBeenCalled();
  });

  it("refuses an address Google has not verified", async () => {
    vi.mocked(exchangeGoogleCode).mockResolvedValue({
      refresh_token: "r",
      id_token: idToken("applications@dali.dartmouth.edu", false),
    } as never);
    expect((await call()).headers.get("Location")).toContain("gmail_error=no_account_email");
    expect(prisma.gmailIntegration.upsert).not.toHaveBeenCalled();
  });

  it("refuses a state cookie issued to a different signed-in user", async () => {
    const res = await loader({
      request: new Request("http://x/admin/authorize-gmail/callback?code=c&state=n.Hiring", {
        headers: { Cookie: "__dali_gmail_oauth_state=n.Hiring.someone-else" },
      }),
    });
    expect(res.headers.get("Location")).toContain("gmail_error=state_mismatch");
    expect(res.headers.get("Set-Cookie")).toContain("Max-Age=0");
    expect(exchangeGoogleCode).not.toHaveBeenCalled();
  });

  it("clears the state cookie once the connection is stored", async () => {
    expect((await call()).headers.get("Set-Cookie")).toContain("__dali_gmail_oauth_state=; ");
  });
});
