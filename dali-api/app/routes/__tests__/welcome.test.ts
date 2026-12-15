import { describe, it, expect, beforeEach, vi } from "vitest";

// Hoist mocks before imports.
const mockGetBetterAuthUser = vi.hoisted(() => vi.fn());
const mockCaptureDartmouthIdentity = vi.hoisted(() => vi.fn());
const mockUserUpdate = vi.hoisted(() => vi.fn());
const mockPasskeyCount = vi.hoisted(() => vi.fn());
const impersonation = vi.hoisted(() => ({ by: undefined as string | undefined }));

vi.mock("~/lib/db.server", () => ({
  prisma: {
    user: { update: mockUserUpdate },
    passkey: { count: mockPasskeyCount },
    // The loader resolves the auth-dress flag; no rows means defaults (off).
    featureFlag: { findMany: async () => [] },
  },
}));

vi.mock("~/lib/betterauth-compat.server", () => ({
  getBetterAuthUser: mockGetBetterAuthUser,
  resolveBetterAuthAuth: async (request: Request) => {
    const user = await mockGetBetterAuthUser(request);
    if (!user) return null;
    return { user, sessionId: "s1", ...(impersonation.by ? { impersonatedBy: impersonation.by } : {}) };
  },
}));


vi.mock("~/lib/dartmouth-capture.server", () => ({
  captureDartmouthIdentity: mockCaptureDartmouthIdentity,
}));

import { loader, action } from "~/routes/welcome";

const DARTMOUTH_USER = {
  sub: "user-dart-1",
  email: "ada@dartmouth.edu",
  type: "dartmouth",
  firstName: undefined,
  lastName: undefined,
};

const MEMBER_USER = {
  sub: "user-member-1",
  email: "ada@dali.dartmouth.edu",
  type: "member",
  firstName: "Ada",
  lastName: "Lovelace",
};

const PARTNER_USER = {
  sub: "user-partner-1",
  email: "ada@company.com",
  type: "partner",
  firstName: undefined,
  lastName: undefined,
};

function makeRequest(url = "http://localhost/welcome?door=dartmouth") {
  return new Request(url);
}

function makePostRequest(body: Record<string, string>) {
  const form = new URLSearchParams(body);
  return new Request("http://localhost/welcome", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  impersonation.by = undefined;
  mockGetBetterAuthUser.mockResolvedValue(DARTMOUTH_USER);
  mockCaptureDartmouthIdentity.mockResolvedValue({ netIdCaptured: false });
  mockUserUpdate.mockResolvedValue({});
  mockPasskeyCount.mockResolvedValue(0);
});

// ── Loader ────────────────────────────────────────────────────────────────────

describe("GET /welcome loader", () => {

  it("no session redirects to /login", async () => {
    mockGetBetterAuthUser.mockResolvedValue(null);
    const res = (await loader({ request: makeRequest() } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/login");
  });

  it("missing door redirects to /", async () => {
    const res = (await loader({
      request: makeRequest("http://localhost/welcome"),
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
  });

  it("invalid door redirects to /", async () => {
    const res = (await loader({
      request: makeRequest("http://localhost/welcome?door=hacker"),
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
  });

  it("valid door=dartmouth returns the setup step with email + door + needsName=true", async () => {
    const result = await loader({ request: makeRequest() } as any);
    expect(result).toEqual({
      step: "setup",
      email: "ada@dartmouth.edu",
      door: "dartmouth",
      next: null,
      needsName: true,
    });
  });

  it("setup step passes a safe next through and drops an unsafe one", async () => {
    mockGetBetterAuthUser.mockResolvedValue(PARTNER_USER);
    const at = (url: string) => loader({ request: makeRequest(url) } as any);
    expect(await at("http://localhost/welcome?door=partner&next=%2Fpartner%2Fapply")).toMatchObject({
      step: "setup",
      next: "/partner/apply",
    });
    expect(await at("http://localhost/welcome?door=partner&next=%2F%2Fevil.com")).toMatchObject({
      next: null,
    });
  });

  it("user with firstName has needsName=false", async () => {
    mockGetBetterAuthUser.mockResolvedValue(MEMBER_USER);
    const result = await loader({
      request: makeRequest("http://localhost/welcome?door=member"),
    } as any);
    expect(result).toMatchObject({ step: "setup", needsName: false });
  });

  it("step=passkey (signup, door) offers the passkey step with the door's destination", async () => {
    const result = await loader({
      request: makeRequest("http://localhost/welcome?door=partner&step=passkey"),
    } as any);
    expect(result).toEqual({ step: "passkey", destination: "/partner" });
  });

  it("step=passkey (post-login, next) offers it with the safe next as destination", async () => {
    const result = await loader({
      request: makeRequest("http://localhost/welcome?step=passkey&next=%2Fcalendar"),
    } as any);
    expect(result).toEqual({ step: "passkey", destination: "/calendar" });
  });

  it("step=passkey skips (redirects) when the user already has a passkey", async () => {
    mockPasskeyCount.mockResolvedValue(1);
    const res = (await loader({
      request: makeRequest("http://localhost/welcome?door=partner&step=passkey"),
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/partner");
  });

  it("step=passkey skips when the dismissal cookie is present (no DB hit)", async () => {
    const res = (await loader({
      request: new Request("http://localhost/welcome?door=member&step=passkey", {
        headers: { cookie: "dali_pk_prompt=1" },
      }),
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
    expect(mockPasskeyCount).not.toHaveBeenCalled();
  });
});

// ── Action — no session ──────────────────────────────────────────────────────

describe("POST /welcome action — guards", () => {

  it("no session redirects to /login", async () => {
    mockGetBetterAuthUser.mockResolvedValue(null);
    const res = (await action({
      request: makePostRequest({ door: "dartmouth", intent: "finish" }),
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/login");
  });

  it("refuses to write on a session an admin started as this user", async () => {
    impersonation.by = "admin-1";
    const res = (await action({
      request: makePostRequest({ door: "dartmouth", fullName: "Ada Lovelace" }),
    } as any)) as Response;
    expect(res.status).toBe(403);
    expect(mockCaptureDartmouthIdentity).not.toHaveBeenCalled();
    expect(mockUserUpdate).not.toHaveBeenCalled();
  });
});

// ── Action — dartmouth door ───────────────────────────────────────────────────

describe("POST /welcome action — dartmouth door", () => {
  it("provisions dartmouth identity when email is @dartmouth.edu", async () => {
    const res = (await action({
      request: makePostRequest({
        door: "dartmouth",
        fullName: "Ada Lovelace",
        intent: "skip",
      }),
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/welcome?door=dartmouth&step=passkey");
    expect(mockCaptureDartmouthIdentity).toHaveBeenCalledWith(
      expect.objectContaining({ userId: DARTMOUTH_USER.sub, fullName: "Ada Lovelace" }),
    );
  });

  it("rejects when session email is not @dartmouth.edu", async () => {
    mockGetBetterAuthUser.mockResolvedValue({ ...DARTMOUTH_USER, email: "ada@gmail.com" });
    const result = await action({
      request: makePostRequest({
        door: "dartmouth",
        fullName: "Ada Lovelace",
        intent: "skip",
      }),
    } as any);
    expect(result).toMatchObject({ error: expect.stringContaining("@dartmouth.edu") });
    expect(mockCaptureDartmouthIdentity).not.toHaveBeenCalled();
  });

  it("requires a name when needsName (no firstName on user)", async () => {
    const result = await action({
      request: makePostRequest({ door: "dartmouth", intent: "skip" }),
    } as any);
    expect(result).toMatchObject({ error: expect.stringContaining("full name") });
  });
});

// ── Action — door routing ─────────────────────────────────────────────────────

describe("POST /welcome action — door destinations", () => {
  it("member door setup advances to the passkey step (carrying the door)", async () => {
    mockGetBetterAuthUser.mockResolvedValue(MEMBER_USER);
    const res = (await action({
      request: makePostRequest({ door: "member", intent: "skip" }),
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/welcome?door=member&step=passkey");
  });

  it("partner door setup advances to the passkey step (carrying the door)", async () => {
    mockGetBetterAuthUser.mockResolvedValue(PARTNER_USER);
    const res = (await action({
      request: makePostRequest({ door: "partner", intent: "skip", fullName: "Ada Lovelace" }),
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/welcome?door=partner&step=passkey");
  });

  it("partner door setup keeps next so they land where they were headed", async () => {
    mockGetBetterAuthUser.mockResolvedValue(PARTNER_USER);
    const res = (await action({
      request: makePostRequest({ door: "partner", fullName: "Ada Lovelace", next: "/partner/apply" }),
    } as any)) as Response;
    expect(res.headers.get("Location")).toBe(
      "/welcome?door=partner&step=passkey&next=%2Fpartner%2Fapply",
    );
  });

  it("drops an unsafe next on setup", async () => {
    mockGetBetterAuthUser.mockResolvedValue(PARTNER_USER);
    const res = (await action({
      request: makePostRequest({ door: "partner", fullName: "Ada Lovelace", next: "//evil.com" }),
    } as any)) as Response;
    expect(res.headers.get("Location")).toBe("/welcome?door=partner&step=passkey");
  });
});

// ── Action — dismiss passkey ──────────────────────────────────────────────────

describe("POST /welcome action — dismiss passkey", () => {
  it("sets the dismissal cookie and redirects to the safe next", async () => {
    const res = (await action({
      request: makePostRequest({ intent: "dismiss-passkey", next: "/tasks" }),
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/tasks");
    const cookies = res.headers.getSetCookie?.() ?? [res.headers.get("Set-Cookie")!];
    expect(cookies.some((c: string) => c.includes("dali_pk_prompt=1"))).toBe(true);
  });

  it("falls back to / when next is unsafe", async () => {
    const res = (await action({
      request: makePostRequest({ intent: "dismiss-passkey", next: "//evil.com" }),
    } as any)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
  });
});
