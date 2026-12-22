import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/partners/lib/partner-emails.server");
vi.mock("~/partners/lib/partner-notify.server", () => ({ notifyPartners: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { sendContractSentEmail } from "~/partners/lib/partner-emails.server";
import { notifyPartners } from "~/partners/lib/partner-notify.server";
import {
  pickContractSigner,
  resolveContractSigner,
  listPartnerContractDocuments,
  partnerContractStatus,
  resolvePartnerContractVariables,
  sendPartnerContract,
  onPartnerContractSigned,
  handleContractIntent,
} from "~/partners/lib/partner-contract.server";

const db = prisma as unknown as Record<string, any>;
const APP_ID = "app-1";
const contact = (id: string) => ({ id, name: `Name ${id}`, email: `${id}@example.edu`, userId: `u-${id}` });
const applicant = contact("applicant");
const primary = contact("primary");
const orgWith = (primaryContactId: string | null, memberships = [{ id: "m1", contact: primary }]) => ({
  primaryContactId,
  memberships,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.partnerActivity.create.mockResolvedValue({});
  db.partnerApplication.updateMany.mockResolvedValue({ count: 1 });
});

describe("pickContractSigner", () => {
  it("is the org's primary contact when they are an active member", () => {
    expect(pickContractSigner({ applicantContact: applicant, partnerOrg: orgWith("m1") })).toEqual({
      contactId: "primary",
      name: "Name primary",
      email: "primary@example.edu",
      userId: "u-primary",
    });
  });

  it("is the applicant when the primary membership has ended", () => {
    expect(pickContractSigner({ applicantContact: applicant, partnerOrg: orgWith("m1", []) })?.contactId).toBe("applicant");
  });

  it("is the applicant when there is no org", () => {
    expect(pickContractSigner({ applicantContact: applicant, partnerOrg: null })?.contactId).toBe("applicant");
  });

  it("is the applicant when the org has no primary contact", () => {
    expect(pickContractSigner({ applicantContact: applicant, partnerOrg: orgWith(null) })?.contactId).toBe("applicant");
  });

  it("is null with neither a primary nor an applicant", () => {
    expect(pickContractSigner({ applicantContact: null, partnerOrg: null })).toBeNull();
  });
});

describe("resolveContractSigner", () => {
  it("reads the application and applies the rule", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({ applicantContact: applicant, partnerOrg: orgWith("m1") });
    expect((await resolveContractSigner(APP_ID))?.contactId).toBe("primary");
  });

  it("is null for a missing application", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(null);
    expect(await resolveContractSigner(APP_ID)).toBeNull();
  });
});

describe("listPartnerContractDocuments", () => {
  it("lists published, non-archived documents flagged kind=PartnerContract", async () => {
    db.signingDocument.findMany.mockResolvedValue([
      { id: "doc-1", name: "Standard Partner Contract" },
    ]);
    const docs = await listPartnerContractDocuments();
    expect(db.signingDocument.findMany).toHaveBeenCalledWith({
      where: {
        kind: "PartnerContract",
        archivedAt: null,
        versions: { some: { publishedAt: { not: null } } },
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });
    expect(docs).toEqual([{ id: "doc-1", title: "Standard Partner Contract" }]);
  });
});

describe("resolvePartnerContractVariables", () => {
  it("resolves fee, funding type, and org/partner names", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      title: "Gallery Kiosk",
      fundingType: "DALI_GL",
      feeCents: 500000,
      legalEntityName: "Acme LLC",
      legalEntityAddress: "123 Main St",
      applicantContact: contact("applicant"),
      partnerOrg: { name: "Acme", ...orgWith(null) },
      targetTerms: [{ term: { code: "26F" } }],
    });

    const vars = await resolvePartnerContractVariables(APP_ID);

    expect(vars).toEqual({
      partnerName: "Name applicant",
      orgName: "Acme",
      legalEntityName: "Acme LLC",
      legalEntityAddress: "123 Main St",
      fee: "$5,000.00",
      fundingType: "DALI GL",
      projectTitle: "Gallery Kiosk",
      term: "26F",
    });
  });

  it("names the primary contact as the signing partner", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      title: "Gallery Kiosk",
      fundingType: null,
      feeCents: null,
      legalEntityName: null,
      legalEntityAddress: null,
      applicantContact: applicant,
      partnerOrg: { name: "Acme", ...orgWith("m1") },
      targetTerms: [],
    });
    const vars = await resolvePartnerContractVariables(APP_ID);
    expect(vars.partnerName).toBe("Name primary");
  });

  it("falls back to the applicant's name when there is no org yet", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      title: "Gallery Kiosk",
      fundingType: null,
      feeCents: null,
      legalEntityName: null,
      legalEntityAddress: null,
      applicantContact: { ...applicant, name: "Ada Lovelace" },
      partnerOrg: null,
      targetTerms: [],
    });

    const vars = await resolvePartnerContractVariables(APP_ID);
    expect(vars.orgName).toBe("Ada Lovelace");
    expect(vars.fee).toBe("");
    expect(vars.fundingType).toBe("");
    expect(vars.term).toBe("");
  });
});

describe("sendPartnerContract", () => {
  it("creates the binding, stores contractBindingId, logs, and emails the partner", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      id: APP_ID,
      applicantContact: { ...applicant, name: "Ada Lovelace", email: "ada@acme.com" },
      partnerOrg: null,
    });
    db.signingDocumentVersion.findFirst.mockResolvedValue({ id: "ver-1", body: [] });
    db.signingBinding.upsert.mockResolvedValue({ id: "binding-1" });
    db.partnerApplication.update.mockResolvedValue({});
    db.signingSignature.upsert.mockResolvedValue({});

    const request = new Request("http://x");
    const result = await sendPartnerContract({
      applicationId: APP_ID,
      documentId: "doc-1",
      actorUserId: "core-1",
      request,
    });

    expect(result).toEqual({ ok: true, bindingId: "binding-1" });
    expect(emit).toHaveBeenCalledWith(db, {
      type: "partner.contract.sent",
      entityId: APP_ID,
      actor: { kind: "member", userId: "core-1" },
      data: { documentId: "doc-1", bindingId: "binding-1" },
      request,
    });
    expect(db.signingBinding.upsert).toHaveBeenCalledWith({
      where: { documentId_scopeKey: { documentId: "doc-1", scopeKey: `partner-app:${APP_ID}` } },
      create: { documentId: "doc-1", versionId: "ver-1", scopeKey: `partner-app:${APP_ID}`, termId: null, cycleId: null },
      update: { versionId: "ver-1", rescindedAt: null, rescindNote: null },
      select: { id: true },
    });
    expect(emit).toHaveBeenCalledTimes(3);
    expect(emit).toHaveBeenCalledWith(db, {
      type: "partner.application.updated",
      entityId: APP_ID,
      actor: { kind: "member", userId: "core-1" },
      data: { fields: ["contractBindingId"] },
      request,
    });
    expect(emit).toHaveBeenCalledWith(db, {
      type: "signing.binding.set",
      entityId: "binding-1",
      actor: { kind: "member", userId: "core-1" },
      data: { documentId: "doc-1", versionId: "ver-1", scopeKey: `partner-app:${APP_ID}` },
      request,
    });
    expect(db.partnerApplication.updateMany).toHaveBeenCalledWith({
      where: { id: APP_ID },
      data: { contractBindingId: "binding-1" },
    });
    expect(db.partnerActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: "ContractSent" }),
      }),
    );
    expect(sendContractSentEmail).toHaveBeenCalledWith(
      "ada@acme.com",
      "Ada Lovelace",
      expect.stringContaining(`/partner/applications/${APP_ID}/sign-contract`),
      { applicationId: APP_ID, actorUserId: expect.any(String) },
    );
  });

  it("emits nothing and sends no email when the binding write throws", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      id: APP_ID,
      applicantContact: { ...applicant, name: "Ada", email: "ada@acme.com" },
      partnerOrg: null,
    });
    db.signingDocumentVersion.findFirst.mockResolvedValue({ id: "ver-1", body: [] });
    db.signingBinding.upsert.mockRejectedValue(new Error("boom"));
    await expect(sendPartnerContract({ applicationId: APP_ID, documentId: "doc-1", actorUserId: "core-1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(sendContractSentEmail).not.toHaveBeenCalled();
  });

  it("emails the org's primary contact instead of the applicant", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      id: APP_ID,
      applicantContact: applicant,
      partnerOrg: orgWith("m1"),
    });
    db.signingDocumentVersion.findFirst.mockResolvedValue({ id: "ver-1", body: [] });
    db.signingBinding.upsert.mockResolvedValue({ id: "binding-1" });
    db.partnerApplication.update.mockResolvedValue({});

    await sendPartnerContract({ applicationId: APP_ID, documentId: "doc-1", actorUserId: "core-1" });

    expect(sendContractSentEmail).toHaveBeenCalledTimes(1);
    expect(sendContractSentEmail).toHaveBeenCalledWith(
      "primary@example.edu",
      "Name primary",
      expect.any(String),
      expect.any(Object),
    );
  });

  it("errors when the document has no published version", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      id: APP_ID,
      applicantContact: { ...applicant, name: "Ada", email: "ada@acme.com" },
      partnerOrg: null,
    });
    db.signingDocumentVersion.findFirst.mockResolvedValue(null);

    const result = await sendPartnerContract({
      applicationId: APP_ID,
      documentId: "doc-1",
      actorUserId: "core-1",
    });
    expect(result).toEqual({ error: "That document has no published version to send." });
    expect(db.signingBinding.upsert).not.toHaveBeenCalled();
  });

  it("errors when the application does not exist", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(null);
    const result = await sendPartnerContract({
      applicationId: APP_ID,
      documentId: "doc-1",
      actorUserId: "core-1",
    });
    expect(result).toEqual({ error: "Application not found." });
  });
});

describe("partnerContractStatus", () => {
  it("is NotSent when no binding has been created", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({ contractBindingId: null });
    const status = await partnerContractStatus(APP_ID);
    expect(status).toEqual({ state: "NotSent", bindingId: null, signedAt: null });
  });

  it("is Sent when a binding exists with no matching signature", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({ contractBindingId: "binding-1" });
    db.signingBinding.findUnique.mockResolvedValue({ versionId: "ver-1", signatures: [] });
    const status = await partnerContractStatus(APP_ID);
    expect(status).toEqual({ state: "Sent", bindingId: "binding-1", signedAt: null });
  });

  it("is Signed with a PDF link when the member has signed the in-force version", async () => {
    const signedAt = new Date("2026-10-01T12:00:00Z");
    db.partnerApplication.findUnique.mockResolvedValue({ contractBindingId: "binding-1" });
    db.signingBinding.findUnique.mockResolvedValue({
      versionId: "ver-1",
      signatures: [{ versionId: "ver-1", signedAt }],
    });
    const status = await partnerContractStatus(APP_ID);
    expect(status).toEqual({
      state: "Signed",
      bindingId: "binding-1",
      signedAt: signedAt.toISOString(),
      pdfUrl: `/api/partner-applications/${APP_ID}/contract.pdf`,
    });
  });

  it("does not count a signature on a superseded version as Signed", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({ contractBindingId: "binding-1" });
    db.signingBinding.findUnique.mockResolvedValue({
      versionId: "ver-2",
      signatures: [{ versionId: "ver-1", signedAt: new Date() }],
    });
    const status = await partnerContractStatus(APP_ID);
    expect(status.state).toBe("Sent");
  });
});

describe("onPartnerContractSigned", () => {
  it("logs ContractSigned and notifies Core", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({ title: "Gallery Kiosk" });
    await onPartnerContractSigned({ applicationId: APP_ID, bindingId: "binding-1" });

    expect(db.partnerActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: "ContractSigned" }) }),
    );
    expect(notifyPartners).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "partner.contract_signed",
        title: "Gallery Kiosk signed their contract",
      }),
    );
  });
});

describe("handleContractIntent", () => {
  it("requires a documentId", async () => {
    const fd = new FormData();
    const result = await handleContractIntent(fd, { applicationId: APP_ID, actorUserId: "core-1" });
    expect(result).toEqual({ error: "Choose a document to send." });
  });

  it("delegates to sendPartnerContract", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      id: APP_ID,
      applicantContact: { ...applicant, name: "Ada", email: "ada@acme.com" },
      partnerOrg: null,
    });
    db.signingDocumentVersion.findFirst.mockResolvedValue({ id: "ver-1", body: [] });
    db.signingBinding.upsert.mockResolvedValue({ id: "binding-1" });

    const fd = new FormData();
    fd.set("documentId", "doc-1");
    const result = await handleContractIntent(fd, { applicationId: APP_ID, actorUserId: "core-1" });
    expect(result).toEqual({ ok: true });
  });
});
