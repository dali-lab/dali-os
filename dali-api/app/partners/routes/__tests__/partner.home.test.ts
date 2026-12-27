import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartnerAccount: vi.fn() }));
vi.mock("~/partners/lib/partner-home.server", () => ({ loadPartnerHome: vi.fn() }));

import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { loadPartnerHome } from "~/partners/lib/partner-home.server";
import { loader, handle } from "~/partners/routes/partner.home";

beforeEach(() => vi.resetAllMocks());

describe("partner home loader", () => {
  it("loads the home data for the viewer's contact and orgs and adds the first name", async () => {
    vi.mocked(requirePartnerAccount).mockResolvedValue({
      auth: { user: { firstName: "Ada" } },
      contact: { id: "c1" },
      memberships: [{ orgId: "o1" }],
    } as never);
    vi.mocked(loadPartnerHome).mockResolvedValue({ applications: [], projects: [], waiting: [] });
    const data = await loader({ request: new Request("http://localhost/partner"), params: {}, context: {} } as never);
    expect(loadPartnerHome).toHaveBeenCalledWith({ contactId: "c1", orgIds: ["o1"] });
    expect(data).toEqual({ firstName: "Ada", applications: [], projects: [], waiting: [] });
  });
});

describe("partner home breadcrumb", () => {
  it("is a single Home leaf", () => {
    const trail = handle.breadcrumbTrail();
    expect(trail).toHaveLength(1);
    expect(trail[0]).toMatchObject({ label: "Home" });
    expect("to" in trail[0]!).toBe(false);
  });
});
