import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartnerAccount: vi.fn() }));
vi.mock("~/partners/lib/partner-finance.server", () => ({ setSowState: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { setSowState } from "~/partners/lib/partner-finance.server";
import { action } from "~/partners/routes/partner.applications.$id";

const db = prisma as unknown as Record<string, any>;

function call(intent: string) {
  const request = new Request("http://localhost/partner/applications/app-1", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ intent }).toString(),
  });
  return action({ request, params: { id: "app-1" }, context: {} } as any);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePartnerAccount).mockResolvedValue({
    contact: { id: "contact-1" },
    auth: { user: { sub: "user-77" } },
  } as never);
  db.partnerApplication.findFirst.mockResolvedValue({ id: "app-1", stage: "Accepted" });
});

describe("partner sow-accept", () => {
  it("approves as the signed-in partner user, not an anonymous actor", async () => {
    vi.mocked(setSowState).mockResolvedValue({ ok: true });
    const res = await call("sow-accept");
    expect(res).toEqual({ ok: true });
    expect(setSowState).toHaveBeenCalledWith({ applicationId: "app-1", to: "Accepted", actorUserId: "user-77" });
  });

  it("returns the transition error", async () => {
    vi.mocked(setSowState).mockResolvedValue({ error: "Can't move" });
    expect(await call("sow-accept")).toEqual({ error: "Can't move" });
  });

  it("only touches the viewer's own application", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(null);
    await expect(call("sow-accept")).rejects.toBeInstanceOf(Response);
    expect(setSowState).not.toHaveBeenCalled();
  });
});
