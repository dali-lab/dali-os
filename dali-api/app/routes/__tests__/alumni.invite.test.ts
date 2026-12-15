import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/alumni/lib/alumni-onboarding.server", () => ({ alumniLandingFor: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/betterauth-session.server", () => ({ mintBetterAuthSession: vi.fn() }));
vi.mock("~/lib/betterauth-cookie.server", () => ({ appendBetterAuthSessionCookie: vi.fn() }));
vi.mock("~/members/lib/contact-email.server", () => ({ adoptInviteAddress: vi.fn() }));
vi.mock("~/alumni/lib/alumni-invite.server", () => ({
  loadInviteHistory: vi.fn(),
  lookupAlumniInvite: vi.fn(),
  redeemAlumniInvite: vi.fn(),
  sendFreshAlumniInvite: vi.fn(),
}));

import { requireAuth } from "~/lib/auth";
import { alumniLandingFor } from "~/alumni/lib/alumni-onboarding.server";
import { logAuditEvent } from "~/lib/audit";
import { mintBetterAuthSession } from "~/lib/betterauth-session.server";
import { appendBetterAuthSessionCookie } from "~/lib/betterauth-cookie.server";
import { adoptInviteAddress } from "~/members/lib/contact-email.server";
import { loadInviteHistory, lookupAlumniInvite, redeemAlumniInvite, sendFreshAlumniInvite } from "~/alumni/lib/alumni-invite.server";
import { action, loader } from "../alumni.invite.$token";

const url = "https://os.example/alumni/invite/tok";
const params = { token: "tok" };
const runLoader = () => loader({ request: new Request(url), params } as never) as Promise<unknown>;
const post = (fields: Record<string, string> = {}) =>
  action({ request: new Request(url, { method: "POST", body: new URLSearchParams(fields) }), params } as never) as Promise<unknown>;

const history = {
  classYear: 2022,
  projectCount: 2,
  projectNames: ["Alpha", "Beta"],
  terms: [{ code: "20W", family: "design" as const, projects: ["Alpha"], role: "Design" }],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadInviteHistory).mockResolvedValue(history);
  vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
  vi.mocked(alumniLandingFor).mockImplementation(async (_id, path) => path);
  vi.mocked(mintBetterAuthSession).mockResolvedValue({ token: "sess", expiresAt: new Date(), sessionId: "s1" });
  vi.mocked(appendBetterAuthSessionCookie).mockImplementation(async (headers) => {
    headers.append("Set-Cookie", "ba=sess; Path=/");
  });
});

describe("loader", () => {
  it("shows the welcome for a valid link and never consumes it", async () => {
    vi.mocked(lookupAlumniInvite).mockResolvedValue({ status: "valid", userId: "u1", firstName: "Ada" });
    expect(await runLoader()).toEqual({ status: "valid", firstName: "Ada", history, signedInAs: null });
    expect(loadInviteHistory).toHaveBeenCalledWith("u1");
    expect(redeemAlumniInvite).not.toHaveBeenCalled();
    expect(mintBetterAuthSession).not.toHaveBeenCalled();
  });

  it("gives expired, used and unknown links the same neutral answer", async () => {
    for (const status of ["expired", "used", "unknown"] as const) {
      vi.mocked(lookupAlumniInvite).mockResolvedValue({ status, userId: "u1", firstName: "Ada" });
      expect(await runLoader()).toEqual({ status: "unavailable" });
    }
    expect(loadInviteHistory).not.toHaveBeenCalled();
  });

  it("sends someone already signed in as that user to the landing check's answer", async () => {
    vi.mocked(lookupAlumniInvite).mockResolvedValue({ status: "used", userId: "u1", firstName: "Ada" });
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
    vi.mocked(alumniLandingFor).mockResolvedValue("/alumni/onboarding?next=%2F");
    expect(((await runLoader()) as Response).headers.get("Location")).toBe("/alumni/onboarding?next=%2F");
    expect(alumniLandingFor).toHaveBeenCalledWith("u1", "/", expect.any(Request));
    vi.mocked(alumniLandingFor).mockResolvedValue("/");
    expect(((await runLoader()) as Response).headers.get("Location")).toBe("/");
  });

  it("tells someone signed in as another user who they are signed in as, and still shows the invite", async () => {
    vi.mocked(lookupAlumniInvite).mockResolvedValue({ status: "valid", userId: "u1", firstName: "Ada" });
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u2", firstName: "Grace", lastName: "Hopper" } } as never);
    expect(await runLoader()).toEqual({ status: "valid", firstName: "Ada", history, signedInAs: "Grace Hopper" });
  });
});

describe("action", () => {
  it("redeems, signs in with cookies, adopts the invite address and lands where the landing check says", async () => {
    vi.mocked(redeemAlumniInvite).mockResolvedValue({ ok: true, userId: "u1", sentTo: "ada@example.com" });
    vi.mocked(alumniLandingFor).mockResolvedValue("/alumni/onboarding?next=%2F");

    const res = (await post()) as Response;

    expect(res.headers.get("Location")).toBe("/alumni/onboarding?next=%2F");
    expect(alumniLandingFor).toHaveBeenCalledWith("u1", "/", expect.any(Request));
    expect(res.headers.getSetCookie().join(";")).toContain("ba=sess");
    expect(mintBetterAuthSession).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1" }));
    expect(adoptInviteAddress).toHaveBeenCalledWith("u1", "ada@example.com", expect.any(Request));
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "login.success", userId: "u1", metadata: { via: "alumni-invite", method: "alumni-invite" } }),
    );
  });

  it("signs nobody in when the link was already used", async () => {
    vi.mocked(redeemAlumniInvite).mockResolvedValue({ ok: false });
    expect(await post()).toEqual({ expired: true });
    expect(mintBetterAuthSession).not.toHaveBeenCalled();
    expect(adoptInviteAddress).not.toHaveBeenCalled();
  });

  it("asks for a fresh link without redeeming, and answers the same either way", async () => {
    expect(await post({ intent: "new-link" })).toEqual({ requested: true });
    expect(sendFreshAlumniInvite).toHaveBeenCalledWith("tok");
    expect(redeemAlumniInvite).not.toHaveBeenCalled();
    expect(mintBetterAuthSession).not.toHaveBeenCalled();
  });
});
