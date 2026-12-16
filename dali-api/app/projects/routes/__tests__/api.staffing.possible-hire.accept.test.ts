import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), forbidden: vi.fn() }));
vi.mock("~/lib/db.server", () => ({ prisma: { domainApplication: { findUnique: vi.fn() } } }));
vi.mock("~/lib/roles", () => ({ canManageStaffing: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/hiring/lib/cycle-access.server", () => ({ requireCycleAccess: vi.fn() }));
vi.mock("~/hiring/lib/waitlist.server", () => ({ acceptFromWaitlist: vi.fn() }));
vi.mock("../../lib/staffing-events.server", () => ({ publishCycleChange: vi.fn() }));

import { requireAuth, forbidden } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { canManageStaffing } from "~/lib/roles";
import { requireCycleAccess } from "~/hiring/lib/cycle-access.server";
import { acceptFromWaitlist } from "~/hiring/lib/waitlist.server";
import { publishCycleChange } from "../../lib/staffing-events.server";
import { action } from "../api.staffing.possible-hire.accept";

const db = prisma as unknown as { domainApplication: { findUnique: ReturnType<typeof vi.fn> } };

function call(body: unknown, method = "POST") {
  return action({
    request: new Request("http://localhost/api/staffing/possible-hire/accept", {
      method,
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  } as never);
}

const good = { cycleId: "sc1", domainApplicationId: "da1" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "lead", email: "l@x.com", type: "user" } } as never);
  vi.mocked(canManageStaffing).mockResolvedValue(true);
  vi.mocked(forbidden).mockReturnValue(new Response("no", { status: 403 }));
  db.domainApplication.findUnique.mockResolvedValue({ application: { applicationCycleId: "hc1" } });
  vi.mocked(requireCycleAccess).mockResolvedValue(null as never);
  vi.mocked(acceptFromWaitlist).mockResolvedValue({ ok: true, releasedDecisionId: "dec1", cycleReopened: false });
});

describe("POST /api/staffing/possible-hire/accept", () => {
  it("returns the auth response when unauthenticated", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response("x", { status: 401 }) } as never);
    expect((await call(good)).status).toBe(401);
    expect(acceptFromWaitlist).not.toHaveBeenCalled();
  });

  it("rejects other methods", async () => {
    const res = await action({ request: new Request("http://localhost/x", { method: "PUT" }) } as never);
    expect(res.status).toBe(405);
  });

  it("is forbidden for people who can't manage staffing", async () => {
    vi.mocked(canManageStaffing).mockResolvedValue(false);
    expect((await call(good)).status).toBe(403);
    expect(acceptFromWaitlist).not.toHaveBeenCalled();
  });

  it.each([["not json"], [{}], [{ cycleId: "sc1" }], [{ cycleId: 1, domainApplicationId: "da1" }]])(
    "400s on a bad body %j",
    async (body) => {
      expect((await call(body)).status).toBe(400);
      expect(acceptFromWaitlist).not.toHaveBeenCalled();
    },
  );

  it("404s for an unknown entry", async () => {
    db.domainApplication.findUnique.mockResolvedValue(null);
    expect((await call(good)).status).toBe(404);
    expect(acceptFromWaitlist).not.toHaveBeenCalled();
  });

  it("passes through a cycle access denial and checks the entry's hiring cycle", async () => {
    vi.mocked(requireCycleAccess).mockResolvedValue(new Response("denied", { status: 403 }) as never);
    expect((await call(good)).status).toBe(403);
    expect(requireCycleAccess).toHaveBeenCalledWith(expect.any(Request), "lead", "hc1");
    expect(acceptFromWaitlist).not.toHaveBeenCalled();
  });

  it("409s when the accept is not ok", async () => {
    vi.mocked(acceptFromWaitlist).mockResolvedValue({ ok: false, reason: "not-waitlisted", message: "Gone." });
    const res = await call(good);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Gone." });
    expect(publishCycleChange).not.toHaveBeenCalled();
  });

  it("404s when the accept reports not-found", async () => {
    vi.mocked(acceptFromWaitlist).mockResolvedValue({ ok: false, reason: "not-found", message: "Missing." });
    expect((await call(good)).status).toBe(404);
  });

  it("accepts with the staffing source, publishes the cycle and returns 201", async () => {
    const res = await call(good);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true, releasedDecisionId: "dec1", cycleReopened: false });
    expect(acceptFromWaitlist).toHaveBeenCalledWith({
      domainApplicationId: "da1",
      actorId: "lead",
      request: expect.any(Request),
      source: "staffing",
    });
    expect(publishCycleChange).toHaveBeenCalledWith("sc1");
  });
});
