import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartnerAccount: vi.fn() }));
vi.mock("~/partners/lib/partner-access", () => ({ partnerHasProjectAccess: vi.fn() }));
vi.mock("~/partners/lib/partner-project-view.server", () => ({ loadPartnerProjectView: vi.fn(), resolvePartnerProjectOrgId: vi.fn() }));
vi.mock("~/partners/lib/partner-returns.server", () => ({ defaultReturnTerm: vi.fn(), startProjectReturn: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabledForEveryone: vi.fn() }));
vi.mock("~/partners/components/PartnerProjectHubView", () => ({ PartnerProjectHubView: () => null }));

import { prisma } from "~/lib/db.server";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { partnerHasProjectAccess } from "~/partners/lib/partner-access";
import { defaultReturnTerm, startProjectReturn } from "~/partners/lib/partner-returns.server";
import { action } from "~/partners/routes/partner.projects.$id";

const db = prisma as unknown as Record<string, any>;

const call = (intent = "request-return") =>
  action({
    request: new Request("http://x/partner/projects/p1", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ intent }).toString(),
    }),
    params: { id: "p1" },
    context: {},
  } as any) as Promise<any>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePartnerAccount).mockResolvedValue({ memberships: [{ orgId: "org-1" }], auth: { user: { sub: "u1" } } } as never);
  vi.mocked(partnerHasProjectAccess).mockResolvedValue(true);
  db.projectPartner.findFirst.mockResolvedValue({ id: "pp1", endedAt: null });
  vi.mocked(defaultReturnTerm).mockResolvedValue({ id: "t27w", code: "27W" });
  vi.mocked(startProjectReturn).mockResolvedValue({ ok: true, applicationId: "a1" });
});

describe("project return action", () => {
  it("404s without project access", async () => {
    vi.mocked(partnerHasProjectAccess).mockResolvedValue(false);
    await expect(call()).rejects.toMatchObject({ status: 404 });
    expect(startProjectReturn).not.toHaveBeenCalled();
  });

  it("404s when none of the viewer's orgs is linked to the project", async () => {
    db.projectPartner.findFirst.mockResolvedValue(null);
    await expect(call()).rejects.toMatchObject({ status: 404 });
    expect(db.projectPartner.findFirst.mock.calls[0][0].where).toEqual({ projectId: "p1", partnerOrgId: { in: ["org-1"] } });
  });

  it("requests the default term as the signed-in partner", async () => {
    expect(await call()).toEqual({ ok: true });
    expect(startProjectReturn).toHaveBeenCalledWith({ projectId: "p1", targetTermIds: ["t27w"], actorUserId: "u1" });
  });

  it("explains an already-open request", async () => {
    vi.mocked(startProjectReturn).mockResolvedValue({ ok: false, error: "already-open" });
    expect(await call()).toEqual({ error: "A request for another term is already open." });
  });

  it("returns an error for the other failures", async () => {
    vi.mocked(startProjectReturn).mockResolvedValue({ ok: false, error: "no-contact" });
    expect(await call()).toHaveProperty("error");
  });

  it("errors without a term to request", async () => {
    vi.mocked(defaultReturnTerm).mockResolvedValue(null);
    expect(await call()).toHaveProperty("error");
    expect(startProjectReturn).not.toHaveBeenCalled();
  });

  it("ignores unknown intents", async () => {
    expect(await call("other")).toHaveProperty("error");
    expect(startProjectReturn).not.toHaveBeenCalled();
  });
});
