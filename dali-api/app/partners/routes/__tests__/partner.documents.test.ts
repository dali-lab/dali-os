import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartnerAccount: vi.fn() }));
vi.mock("~/partners/lib/partner-home.server", () => ({ loadPartnerDocuments: vi.fn() }));

import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { loadPartnerDocuments } from "~/partners/lib/partner-home.server";
import { loader, handle } from "~/partners/routes/partner.documents";

beforeEach(() => {
  vi.resetAllMocks();
});

describe("partner documents loader", () => {
  it("loads documents for the viewer's contact and every org they belong to", async () => {
    vi.mocked(requirePartnerAccount).mockResolvedValue({
      contact: { id: "c1" },
      memberships: [{ orgId: "o1" }, { orgId: "o2" }],
    } as never);
    vi.mocked(loadPartnerDocuments).mockResolvedValue({ invoices: [], agreements: [], dueCents: 0 });
    const data = await loader({ request: new Request("http://localhost/partner/documents"), params: {}, context: {} } as never);
    expect(loadPartnerDocuments).toHaveBeenCalledWith({ contactId: "c1", orgIds: ["o1", "o2"] });
    expect(data).toEqual({ invoices: [], agreements: [], dueCents: 0 });
  });

  it("does not load anything for a signed-out visitor", async () => {
    vi.mocked(requirePartnerAccount).mockRejectedValue(new Response(null, { status: 302 }));
    await expect(
      loader({ request: new Request("http://localhost/partner/documents"), params: {}, context: {} } as never),
    ).rejects.toBeInstanceOf(Response);
    expect(loadPartnerDocuments).not.toHaveBeenCalled();
  });

  it("puts Home before Documents in the trail", () => {
    const trail = handle.breadcrumbTrail();
    expect(trail.map((c) => [c.label, "to" in c ? c.to : undefined])).toEqual([
      ["Home", "/partner"],
      ["Documents", undefined],
    ]);
  });
});
