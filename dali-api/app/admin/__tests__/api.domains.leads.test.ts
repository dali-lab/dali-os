import { describe, it, expect, beforeEach, vi } from "vitest";

const h = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  isAdmin: vi.fn(),
  isLabMember: vi.fn(),
  currentTerm: vi.fn(),
  addDomainLead: vi.fn(),
  removeDomainLead: vi.fn(),
  findMany: vi.fn(),
}));

vi.mock("~/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/auth")>()),
  requireAuth: h.requireAuth,
}));
vi.mock("~/lib/roles", () => ({ isAdmin: h.isAdmin, isLabMember: h.isLabMember, currentTerm: h.currentTerm }));
vi.mock("~/lib/cors", () => ({ withCors: (_r: Request, res: Response) => res, handlePreflight: () => null }));
vi.mock("~/admin/lib/domain-leads.server", () => ({
  addDomainLead: h.addDomainLead,
  removeDomainLead: h.removeDomainLead,
}));
vi.mock("~/lib/db.server", () => ({
  prisma: { domainLeadAssignment: { findMany: h.findMany } },
}));

import { action, loader } from "~/admin/routes/api.domains.$domainId.leads";

const params = { domainId: "d1" };
const req = (method: string, body?: unknown) =>
  new Request("http://x/api/domains/d1/leads", {
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
  });
const call = (fn: typeof action | typeof loader, request: Request) =>
  fn({ request, params } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  h.requireAuth.mockResolvedValue({ ok: true, user: { sub: "admin-1" } });
  h.isAdmin.mockResolvedValue(true);
  h.isLabMember.mockResolvedValue(true);
  h.currentTerm.mockResolvedValue({ id: "t1" });
});

describe("domain leads: admin gate", () => {
  it("returns the auth failure when signed out", async () => {
    h.requireAuth.mockResolvedValue({ ok: false, response: new Response("no", { status: 401 }) });
    expect((await call(loader, req("GET"))).status).toBe(401);
    expect((await call(action, req("POST", { userId: "u1" }))).status).toBe(401);
  });

  it("403s non-admins on loader and every action without touching the DB", async () => {
    h.isAdmin.mockResolvedValue(false);
    expect((await call(loader, req("GET"))).status).toBe(403);
    expect((await call(action, req("POST", { userId: "u1" }))).status).toBe(403);
    expect((await call(action, req("DELETE", { assignmentId: "a1" }))).status).toBe(403);
    expect(h.findMany).not.toHaveBeenCalled();
    expect(h.addDomainLead).not.toHaveBeenCalled();
    expect(h.removeDomainLead).not.toHaveBeenCalled();
  });
});

describe("loader", () => {
  it("lists the leads for the requested domain only", async () => {
    h.findMany.mockResolvedValue([{ id: "a1" }]);
    const res = await call(loader, req("GET"));
    expect(h.findMany).toHaveBeenCalledWith({
      where: { domainId: "d1" },
      include: { user: { select: { id: true, firstName: true, lastName: true, daliEmail: true } }, domain: true, term: true },
    });
    expect(await res.json()).toEqual([{ id: "a1" }]);
  });

  it("never selects private user fields for a lead", async () => {
    h.findMany.mockResolvedValue([]);
    await call(loader, req("GET"));
    const userSelect = h.findMany.mock.calls[0][0].include.user.select;
    for (const field of ["walletPassSecret", "phoneNumber", "birthday", "personalEmail", "photoUrl"]) {
      expect(field in userSelect).toBe(false);
    }
  });
});

describe("POST (add a lead)", () => {
  it("adds the lead for the current term through addDomainLead", async () => {
    h.addDomainLead.mockResolvedValue({ id: "a1" });
    const res = await call(action, req("POST", { userId: "u1" }));
    expect(res.status).toBe(201);
    expect(h.addDomainLead).toHaveBeenCalledWith({
      userId: "u1",
      domainId: "d1",
      termId: "t1",
      actorId: "admin-1",
      request: expect.any(Request),
    });
    expect(await res.json()).toEqual({ id: "a1" });
  });

  it("400s a userId that is not a lab member and creates nothing", async () => {
    h.isLabMember.mockResolvedValue(false);
    const res = await call(action, req("POST", { userId: "outsider" }));
    expect(res.status).toBe(400);
    expect(h.isLabMember).toHaveBeenCalledWith("outsider");
    expect(h.addDomainLead).not.toHaveBeenCalled();
  });

  it("400s a body without a userId and creates nothing", async () => {
    expect((await call(action, req("POST", {}))).status).toBe(400);
    expect(h.addDomainLead).not.toHaveBeenCalled();
  });

  it("500s with an explanation when there is no current term", async () => {
    h.currentTerm.mockResolvedValue(null);
    const res = await call(action, req("POST", { userId: "u1" }));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toMatch(/No current Term/);
    expect(h.addDomainLead).not.toHaveBeenCalled();
  });
});

describe("DELETE (remove a lead)", () => {
  it("removes through removeDomainLead", async () => {
    const res = await call(action, req("DELETE", { assignmentId: "a1" }));
    expect(h.removeDomainLead).toHaveBeenCalledWith({
      assignmentId: "a1",
      actorId: "admin-1",
      request: expect.any(Request),
    });
    expect(await res.json()).toEqual({ ok: true });
  });

  it("400s a body without an assignmentId", async () => {
    expect((await call(action, req("DELETE", {}))).status).toBe(400);
    expect(h.removeDomainLead).not.toHaveBeenCalled();
  });
});

it("405s other methods", async () => {
  expect((await call(action, req("PUT", {}))).status).toBe(405);
});
