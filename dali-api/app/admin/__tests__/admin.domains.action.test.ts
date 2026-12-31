import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ isAdmin: vi.fn(), isCore: vi.fn(), isLabMember: vi.fn(), currentTerm: vi.fn() }));
vi.mock("~/admin/lib/domains.server", () => ({ createDomain: vi.fn(), deleteDomain: vi.fn() }));
vi.mock("~/admin/lib/domain-leads.server", () => ({ addDomainLead: vi.fn(), removeDomainLead: vi.fn() }));
vi.mock("~/admin/lib/eligibility.server", () => ({ applyEligibilityWithNotify: vi.fn(),
  isLeveledDomain: vi.fn(),
  NOT_A_LEVELED_DOMAIN: "That domain doesn't have levels.", removeEligibility: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { isAdmin, isCore, isLabMember, currentTerm } from "~/lib/roles";
import { addDomainLead, removeDomainLead } from "~/admin/lib/domain-leads.server";
import { isLeveledDomain, applyEligibilityWithNotify } from "~/admin/lib/eligibility.server";
import { action } from "~/admin/routes/admin.domains";

function run(fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return action({
    request: new Request("http://localhost/admin/domains", { method: "POST", body }),
    params: {},
    context: {},
  } as never) as Promise<Response | null>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isLeveledDomain).mockResolvedValue(true);
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "me" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(isAdmin).mockResolvedValue(false);
  vi.mocked(isLabMember).mockResolvedValue(true);
  vi.mocked(currentTerm).mockResolvedValue({ id: "t1" } as never);
});

describe("admin.domains action: domain leads", () => {
  it.each<Record<string, string>>([
    { intent: "add-domain-lead", userId: "me", domainId: "d1" },
    { intent: "remove-domain-lead", assignmentId: "a1" },
  ])("refuses $intent from a Core member who is not an Admin", async (fields) => {
    expect((await run(fields))!.status).toBe(403);
    expect(addDomainLead).not.toHaveBeenCalled();
    expect(removeDomainLead).not.toHaveBeenCalled();
  });

  it("lets an Admin add and remove a lead", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);
    await run({ intent: "add-domain-lead", userId: "u1", domainId: "d1" });
    expect(addDomainLead).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1", domainId: "d1", termId: "t1", actorId: "me" }),
    );
    await run({ intent: "remove-domain-lead", assignmentId: "a1" });
    expect(removeDomainLead).toHaveBeenCalledWith(expect.objectContaining({ assignmentId: "a1", actorId: "me" }));
  });

  it("refuses a lead who is not a lab member", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);
    vi.mocked(isLabMember).mockResolvedValue(false);
    expect((await run({ intent: "add-domain-lead", userId: "outsider", domainId: "d1" }))!.status).toBe(400);
    expect(addDomainLead).not.toHaveBeenCalled();
  });

  it.each(["add-eligibility", "set-eligibility-level"])("refuses %s on a system domain like Core", async (intent) => {
    vi.mocked(isLeveledDomain).mockResolvedValue(false);
    expect((await run({ intent, userId: "u1", domainId: "domain_core_system", level: "P3" }))!.status).toBe(400);
    expect(applyEligibilityWithNotify).not.toHaveBeenCalled();
  });

  it("still lets Core set a domain level", async () => {
    expect(await run({ intent: "add-eligibility", userId: "u1", domainId: "d1", level: "P1" })).toBeNull();
    expect(applyEligibilityWithNotify).toHaveBeenCalled();
  });
});
