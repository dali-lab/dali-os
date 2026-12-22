import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartnerAccount: vi.fn() }));
vi.mock("~/partners/lib/partner-contract.server", () => ({
  partnerContractStatus: vi.fn(),
  resolvePartnerContractVariables: vi.fn().mockResolvedValue({}),
  onPartnerContractSigned: vi.fn(),
}));
vi.mock("~/signing/lib/sign.server", () => ({ recordSignature: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { partnerContractStatus } from "~/partners/lib/partner-contract.server";
import { recordSignature } from "~/signing/lib/sign.server";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { partnerApplicationScope } from "~/partners/lib/partner-application-view.server";
import { loader, action } from "~/partners/routes/partner.applications.$id.sign-contract";

const db = prisma as unknown as Record<string, any>;
const APP_ID = "app-1";
const ada = { id: "contact-1", name: "Ada", email: "ada@acme.com", userId: "user-1" };
const pat = { id: "contact-2", name: "Pat", email: "pat@acme.com", userId: "user-2" };
const signable = (over: Record<string, unknown> = {}) => ({
  id: APP_ID,
  title: "Gallery Kiosk",
  contractBindingId: "binding-1",
  applicantContact: ada,
  partnerOrg: null,
  ...over,
});

function req(method: "GET" | "POST" = "GET", body?: FormData) {
  return new Request(`http://localhost/partner/applications/${APP_ID}/sign-contract`, {
    method,
    ...(body ? { body } : {}),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  (requirePartnerAccount as any).mockResolvedValue({
    auth: { user: { sub: "user-1" } },
    contact: { id: "contact-1", name: "Ada", email: "ada@acme.com", userId: "user-1" },
    memberships: [{ orgId: "org-1" }],
  });
});

describe("partner sign-contract loader", () => {
  it("404s when the application belongs to a different contact", async () => {
    // Scoped lookup: findFirst filters by applicantContactId, so a wrong-
    // contact request simply finds nothing — never a 403 that would leak
    // the application's existence.
    db.partnerApplication.findFirst.mockResolvedValue(null);

    await expect(loader({ request: req(), params: { id: APP_ID }, context: {} } as any)).rejects.toMatchObject({
      status: 404,
    });
    expect(db.partnerApplication.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: partnerApplicationScope({ contact: { id: "contact-1" }, memberships: [{ orgId: "org-1" }] }, APP_ID),
      }),
    );
  });

  it("sends the partner back to their application when no contract is out, such as after a withdrawal", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(signable({ contractBindingId: null }));

    const res = await loader({ request: req(), params: { id: APP_ID }, context: {} } as any).catch((r: Response) => r);
    expect((res as Response).headers.get("Location")).toBe(`/partner/applications/${APP_ID}`);
  });

  it("renders the fill view when a contract is sent but not yet signed", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(signable());
    db.signingBinding.findUnique.mockResolvedValue({
      id: "binding-1",
      versionId: "ver-1",
      version: { body: [] },
      signatures: [],
    });

    const data = await loader({ request: req(), params: { id: APP_ID }, context: {} } as any);
    expect(data).toMatchObject({ applicationId: APP_ID, bindingId: "binding-1", signed: false });
  });

  it("marks signed once the member-role signature matches the in-force version", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(signable());
    db.signingBinding.findUnique.mockResolvedValue({
      id: "binding-1",
      versionId: "ver-1",
      version: { body: [] },
      signatures: [{ versionId: "ver-1" }],
    });

    const data = await loader({ request: req(), params: { id: APP_ID }, context: {} } as any);
    expect(data.signed).toBe(true);
  });
});

describe("contract signer", () => {
  const orgWithPrimary = {
    primaryContactId: "m-pat",
    memberships: [{ id: "m-pat", contact: pat }],
  };

  it("404s the loader for a teammate when the org's primary contact is the signer", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(signable({ partnerOrg: orgWithPrimary }));
    await expect(loader({ request: req(), params: { id: APP_ID }, context: {} } as any)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("404s the action for a teammate and records no signature", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(signable({ partnerOrg: orgWithPrimary }));
    const fd = new FormData();
    fd.set("intent", "sign");
    await expect(
      action({ request: req("POST", fd), params: { id: APP_ID }, context: {} } as any),
    ).rejects.toMatchObject({ status: 404 });
    expect(recordSignature).not.toHaveBeenCalled();
  });

  it("lets the primary contact open and sign", async () => {
    (requirePartnerAccount as any).mockResolvedValue({
      auth: { user: { sub: "user-2" } },
      contact: pat,
      memberships: [{ orgId: "org-1" }],
    });
    db.partnerApplication.findFirst.mockResolvedValue(signable({ partnerOrg: orgWithPrimary }));
    db.signingBinding.findUnique.mockResolvedValue({
      id: "binding-1",
      versionId: "ver-1",
      version: { body: [] },
      signatures: [],
    });
    const data = await loader({ request: req(), params: { id: APP_ID }, context: {} } as any);
    expect(data).toMatchObject({ applicationId: APP_ID, signed: false });

    (partnerContractStatus as any).mockResolvedValue({ state: "Sent" });
    (recordSignature as any).mockResolvedValue({ ok: true });
    const fd = new FormData();
    fd.set("intent", "sign");
    await action({ request: req("POST", fd), params: { id: APP_ID }, context: {} } as any);
    expect(recordSignature).toHaveBeenCalledWith(expect.objectContaining({ signerUserId: "user-2" }));
  });

  it("lets the applicant sign when the org has no active primary contact", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(
      signable({ partnerOrg: { primaryContactId: "m-gone", memberships: [] } }),
    );
    db.signingBinding.findUnique.mockResolvedValue({
      id: "binding-1",
      versionId: "ver-1",
      version: { body: [] },
      signatures: [],
    });
    const data = await loader({ request: req(), params: { id: APP_ID }, context: {} } as any);
    expect(data.applicationId).toBe(APP_ID);
  });
});

describe("partner sign-contract action", () => {
  it("404s when the application belongs to a different contact", async () => {
    db.partnerApplication.findFirst.mockResolvedValue(null);
    const fd = new FormData();
    fd.set("intent", "sign");

    await expect(
      action({ request: req("POST", fd), params: { id: APP_ID }, context: {} } as any),
    ).rejects.toMatchObject({ status: 404 });
  });
});
