import { describe, it, expect, beforeEach, vi } from "vitest";

const prisma = vi.hoisted(() => ({ userCalendarLink: { upsert: vi.fn() } }));
const env = vi.hoisted(() => ({ GOOGLE_CLIENT_ID: "cid" as string | undefined, GOOGLE_CLIENT_SECRET: "secret" }));

vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/lib/env.server", () => ({ getEnv: () => env }));
vi.mock("~/lib/app-env", () => ({ getApiBaseUrl: () => "https://dali.example" }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(),
  redirectPartnerToPortal: vi.fn(),
}));
vi.mock("~/calendar/lib/external-cache.server", () => ({ markCalendarChanged: vi.fn() }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({ buildEncryptedTokens: vi.fn(() => "cipher") }));
vi.mock("~/email/lib/mail-connect.server", () => ({ isMailConnectCallback: () => false, completeMailConnect: vi.fn() }));
vi.mock("~/lib/google-oauth", async (orig) => ({
  ...(await orig<typeof import("~/lib/google-oauth")>()),
  exchangeGoogleCode: vi.fn(),
  resolveGoogleEmail: vi.fn(),
}));

import { requireAuth, isLabMemberSession, redirectPartnerToPortal } from "~/lib/auth";
import { exchangeGoogleCode, resolveGoogleEmail, GOOGLE_CALENDAR_SCOPE } from "~/lib/google-oauth";
import { loader as startLoader } from "~/routes/oauth.calendar.google.start";
import { loader as callbackLoader } from "~/routes/integrations.calendar.google.callback";

const start = () => startLoader({ request: new Request("http://localhost/oauth/calendar/google/start") });
const callback = (qs: string, cookie = "__dali_cal_oauth_state=s1") =>
  callbackLoader({
    request: new Request(`http://localhost/integrations/calendar/google/callback?${qs}`, { headers: { Cookie: cookie } }),
  } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  env.GOOGLE_CLIENT_ID = "cid";
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", type: "dartmouth" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(false);
  vi.mocked(redirectPartnerToPortal).mockResolvedValue(null);
  vi.mocked(exchangeGoogleCode).mockResolvedValue({
    access_token: "at",
    refresh_token: "rt",
    expires_in: 3600,
    scope: `openid email ${GOOGLE_CALENDAR_SCOPE}`,
  } as never);
  vi.mocked(resolveGoogleEmail).mockResolvedValue("student@dartmouth.edu");
});

describe("GET /oauth/calendar/google/start", () => {
  it("sends a non-member to Google instead of back to the portal", async () => {
    const res = await start();
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toMatch(/^https:\/\/accounts\.google\.com\//);
    expect(res.headers.get("Set-Cookie")).toContain("__dali_cal_oauth_state=");
  });

  it("keeps partner accounts out", async () => {
    vi.mocked(redirectPartnerToPortal).mockResolvedValue(new Response(null, { status: 302, headers: { Location: "/partner" } }));
    const res = await start();
    expect(res.headers.get("Location")).toBe("/partner");
  });

  it("returns a non-member to their calendar with a message when Google isn't configured", async () => {
    env.GOOGLE_CLIENT_ID = undefined;
    const res = await start();
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/portal/calendar?calendar_link_error=not_configured");
  });

  it("returns a member to /calendar when Google isn't configured", async () => {
    env.GOOGLE_CLIENT_ID = undefined;
    vi.mocked(isLabMemberSession).mockResolvedValue(true);
    const res = await start();
    expect(res.headers.get("Location")).toBe("/calendar?calendar_link_error=not_configured");
  });
});

describe("GET /integrations/calendar/google/callback", () => {
  it("links a non-member's account and returns them to the portal calendar", async () => {
    const res = await callback("code=c&state=s1");
    expect(res.headers.get("Location")).toBe("/portal/calendar?calendar_linked=1");
    expect(prisma.userCalendarLink.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ userId: "u1", externalEmail: "student@dartmouth.edu", oauthTokens: "cipher" }),
      }),
    );
  });

  it("returns a member to /calendar", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(true);
    const res = await callback("code=c&state=s1");
    expect(res.headers.get("Location")).toBe("/calendar?calendar_linked=1");
  });

  it("brings a non-member's failure back to the portal calendar with an error code", async () => {
    const res = await callback("error=access_denied&state=s1");
    expect(res.headers.get("Location")).toBe("/portal/calendar?calendar_link_error=auth_failed");
    expect(prisma.userCalendarLink.upsert).not.toHaveBeenCalled();
  });

  it("flags a state mismatch for a non-member", async () => {
    const res = await callback("code=c&state=s1", "__dali_cal_oauth_state=other");
    expect(res.headers.get("Location")).toBe("/portal/calendar?calendar_link_error=state_mismatch");
  });

  it("keeps partner accounts out", async () => {
    vi.mocked(redirectPartnerToPortal).mockResolvedValue(new Response(null, { status: 302, headers: { Location: "/partner" } }));
    const res = await callback("code=c&state=s1");
    expect(res.headers.get("Location")).toBe("/partner");
    expect(prisma.userCalendarLink.upsert).not.toHaveBeenCalled();
  });
});
