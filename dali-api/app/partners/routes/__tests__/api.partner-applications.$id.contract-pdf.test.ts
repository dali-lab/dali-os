import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302 })) }));
vi.mock("~/lib/pdf/document-pdf.server", () => ({
  renderDocumentPdf: vi.fn(),
  safeFilename: (s: string) => s.replace(/[^a-z0-9]+/gi, "-"),
}));
vi.mock("~/signing/lib/state.server", () => ({ getSignedCopyBody: vi.fn() }));
vi.mock("~/partners/lib/partner-contract.server", () => ({ partnerContractStatus: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { renderDocumentPdf } from "~/lib/pdf/document-pdf.server";
import { getSignedCopyBody } from "~/signing/lib/state.server";
import { partnerContractStatus } from "~/partners/lib/partner-contract.server";
import { partnerApplicationScope } from "~/partners/lib/partner-application-view.server";
import { loader } from "~/partners/routes/api.partner-applications.$id.contract-pdf";

const db = prisma as unknown as Record<string, any>;

function get() {
  return loader({
    request: new Request("http://x/api/partner-applications/app-1/contract.pdf"),
    params: { id: "app-1" },
    context: {},
  } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "teammate-user" } } as never);
  vi.mocked(isCore).mockResolvedValue(false);
  db.partnerContact.findUnique.mockResolvedValue({ id: "c2", memberships: [{ orgId: "org-1" }] });
  db.partnerApplication.findFirst.mockResolvedValue({ id: "app-1" });
  vi.mocked(partnerContractStatus).mockResolvedValue({ state: "Signed", bindingId: "b1", signedAt: "2026-10-05T15:00:00.000Z" });
  db.signingBinding.findUnique.mockResolvedValue({ document: { name: "Partner Agreement" }, version: { body: [{ id: "v" }] } });
  db.signingSignature.findFirst.mockResolvedValue({ signerUserId: "signer-user" });
  vi.mocked(getSignedCopyBody).mockResolvedValue([{ id: "signed" }]);
  vi.mocked(renderDocumentPdf).mockResolvedValue(Buffer.from("%PDF"));
});

describe("partner contract PDF", () => {
  it("serves the signer's signed copy to a teammate who did not sign", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(getSignedCopyBody).toHaveBeenCalledWith("b1", "signer-user", "member");
    expect(renderDocumentPdf).toHaveBeenCalledWith("Partner Agreement", [{ id: "signed" }]);
  });

  it("scopes the lookup to applications the viewer can see", async () => {
    await get();
    expect(db.partnerApplication.findFirst.mock.calls[0][0].where).toEqual(
      partnerApplicationScope({ contact: { id: "c2" }, memberships: [{ orgId: "org-1" }] }, "app-1"),
    );
  });

  it("404s for a partner outside the application's scope", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
    expect(renderDocumentPdf).not.toHaveBeenCalled();
  });

  it("404s for a signed-in user with no partner contact", async () => {
    db.partnerContact.findUnique.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
  });

  it("serves Core without a partner contact", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    db.partnerApplication.findUnique.mockResolvedValue({ id: "app-1" });
    db.partnerContact.findUnique.mockResolvedValue(null);
    expect((await get()).status).toBe(200);
  });

  it("404s until the contract is signed", async () => {
    vi.mocked(partnerContractStatus).mockResolvedValue({ state: "Sent", bindingId: "b1", signedAt: null });
    expect((await get()).status).toBe(404);
    expect(renderDocumentPdf).not.toHaveBeenCalled();
  });

  it("falls back to the version body when there is no frozen copy", async () => {
    vi.mocked(getSignedCopyBody).mockResolvedValue(null);
    await get();
    expect(renderDocumentPdf).toHaveBeenCalledWith("Partner Agreement", [{ id: "v" }]);
  });

  it("returns a readable error when rendering fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(renderDocumentPdf).mockRejectedValue(new Error("chromium down"));
    const res = await get();
    expect(res.status).toBe(500);
    expect(res.headers.get("Content-Type")).toContain("text/plain");
  });

  it("sends a signed-out visitor to log in", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect((await get()).status).toBe(302);
  });
});
