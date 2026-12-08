import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/hiring/lib/confidentiality", () => ({ requireApiSignedOrForbidden: vi.fn(async () => null) }));
vi.mock("~/hiring/lib/post-cycle-accept.server", () => ({
  acceptAfterCycle: vi.fn(),
  loadAcceptForm: vi.fn(),
  lookupApplicant: vi.fn(),
}));

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { acceptAfterCycle, loadAcceptForm, lookupApplicant } from "~/hiring/lib/post-cycle-accept.server";
import { action, loader } from "../api.cycles.$cycleId.accept-after-cycle";

const url = "http://localhost/api/hiring/cycles/cycle-1/accept-after-cycle";
const params = { cycleId: "cycle-1" };

function signIn({ core = true, flag = true } = {}) {
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "core-1" } } as any);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: core } as any);
  vi.mocked(isFeatureEnabled).mockResolvedValue(flag);
}

const post = (body: unknown) =>
  action({ request: new Request(url, { method: "POST", body: JSON.stringify(body) }), params } as any) as Promise<Response>;
const get = (query = "") => loader({ request: new Request(url + query), params } as any) as Promise<Response>;

beforeEach(() => vi.clearAllMocks());

describe("accept-after-cycle route", () => {
  it.each([
    ["not Core", { core: false }],
    ["the flag is off", { flag: false }],
  ])("forbids when %s", async (_label, opts) => {
    signIn(opts);
    expect((await get()).status).toBe(403);
    expect((await post({})).status).toBe(403);
    expect(loadAcceptForm).not.toHaveBeenCalled();
    expect(acceptAfterCycle).not.toHaveBeenCalled();
  });

  it("passes through the confidentiality gate's refusal", async () => {
    signIn();
    vi.mocked(requireApiSignedOrForbidden).mockResolvedValueOnce(Response.json({ error: "Sign first" }, { status: 403 }));
    expect((await post({})).status).toBe(403);
    expect(acceptAfterCycle).not.toHaveBeenCalled();
  });

  it("returns the cycle's form, or the applicant when an email is given", async () => {
    signIn();
    vi.mocked(loadAcceptForm).mockResolvedValue({ cycle: { id: "cycle-1" } } as any);
    expect(await (await get()).json()).toEqual({ cycle: { id: "cycle-1" } });

    vi.mocked(lookupApplicant).mockResolvedValue({ hasAccount: false } as any);
    expect(await (await get("?email=ada%40dartmouth.edu")).json()).toEqual({ applicant: { hasAccount: false } });
    expect(lookupApplicant).toHaveBeenCalledWith("cycle-1", "ada@dartmouth.edu");
  });

  it("404s an unknown cycle", async () => {
    signIn();
    vi.mocked(loadAcceptForm).mockResolvedValue(null);
    expect((await get()).status).toBe(404);
  });

  it("keeps only string answers and passes the actor through", async () => {
    signIn();
    vi.mocked(acceptAfterCycle).mockResolvedValue({ ok: true, applicationId: "a", releasedDecisionId: "d", userCreated: true });
    const res = await post({
      email: "ada@dartmouth.edu",
      firstName: "Ada",
      lastName: "Park",
      domainId: "dom-ux",
      answers: { study: "CS", injected: { evil: true } },
      challengeAnswers: ["not", "an", "object"],
      note: "Short",
    });
    expect(res.status).toBe(201);
    expect(vi.mocked(acceptAfterCycle).mock.calls[0]).toEqual([
      {
        cycleId: "cycle-1",
        email: "ada@dartmouth.edu",
        firstName: "Ada",
        lastName: "Park",
        domainId: "dom-ux",
        challengeFormId: null,
        startTermId: null,
        answers: { study: "CS" },
        challengeAnswers: {},
        note: "Short",
      },
      "core-1",
      expect.any(Request),
    ]);
  });

  it("returns the refusal's status and message", async () => {
    signIn();
    vi.mocked(acceptAfterCycle).mockResolvedValue({ ok: false, status: 409, error: "Ada is already a DALI member." });
    const res = await post({});
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Ada is already a DALI member." });
  });

  it("rejects a body that isn't JSON and non-POST methods", async () => {
    signIn();
    const bad = await action({ request: new Request(url, { method: "POST", body: "nope" }), params } as any);
    expect((bad as Response).status).toBe(400);
    const put = await action({ request: new Request(url, { method: "PUT", body: "{}" }), params } as any);
    expect((put as Response).status).toBe(405);
  });
});
