import { describe, expect, it, vi } from "vitest";

const everyone = vi.fn();
const load = vi.fn();

vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabledForEveryone: (...a: unknown[]) => everyone(...a) }));
vi.mock("~/partners/lib/partner-auth.server", () => ({
  requirePartnerAccount: vi.fn(async () => ({ auth: { user: { sub: "u" } }, memberships: [{ orgId: "o1" }], contact: { email: "a@example.edu" } })),
}));
vi.mock("~/partners/lib/partner-access", () => ({ partnerHasProjectAccess: vi.fn(async () => true) }));
vi.mock("~/partners/lib/partner-project-view.server", () => ({
  loadPartnerProjectView: (...a: unknown[]) => load(...a),
  resolvePartnerProjectOrgId: vi.fn(async () => "o1"),
}));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/partners/lib/partner-returns.server", () => ({ defaultReturnTerm: vi.fn(), startProjectReturn: vi.fn() }));
vi.mock("~/partners/components/PartnerProjectHubView", () => ({ PartnerProjectHubView: () => null }));

import { loader } from "~/partners/routes/partner.projects.$id";

describe("partner project route", () => {
  it.each([true, false])("asks the everyone flag, not a per-user one, and passes %s on", async (on) => {
    everyone.mockResolvedValue(on);
    load.mockResolvedValue({ project: { id: "p1" } });
    const request = new Request("http://x/partner/projects/p1");
    await loader({ request, params: { id: "p1" } } as never);
    expect(everyone).toHaveBeenCalledWith("product-tracking", request);
    expect(load).toHaveBeenCalledWith("p1", "o1", { email: "a@example.edu" }, { productTracking: on, viewerUserId: "u" });
  });
});
