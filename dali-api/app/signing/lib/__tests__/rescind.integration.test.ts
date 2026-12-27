import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/gmail", () => ({ sendEmail: vi.fn(async () => ({ id: "m" })) }));
vi.mock("~/lib/pdf/document-pdf.server", () => ({
  renderDocumentPdf: vi.fn(async () => Buffer.from("pdf")),
  safeFilename: (s: string) => s,
}));

import { prisma } from "~/lib/db.server";
import { sendPartnerContract, partnerContractStatus, withdrawPartnerContract } from "~/partners/lib/partner-contract.server";
import { runSigningIssuance } from "~/jobs/signing-issuance.server";
import { activateVersion } from "../activate.server";
import { CLOSED_MESSAGE } from "../closed";
import { getAgreementsOverview } from "../console.server";
import { setSigningDocumentArchived } from "../document.server";
import { issueTermAgreements, previewTermIssue } from "../issue.server";
import { notifySignRequest } from "../notify.server";
import { rescindBinding } from "../rescind.server";
import { recordSignature } from "../sign.server";
import { listOutstandingBindings } from "../state.server";

const request = new Request("http://localhost/sign");
const BODY = [{ id: "p", type: "paragraph", props: {}, content: [], children: [] }];

let core: string;
let ada: string;
let alan: string;
let termId: string;
let documentId: string;
let v1: string;

async function member(firstName: string) {
  const u = await prisma.user.create({
    data: { firstName, lastName: "Test", daliEmail: `${firstName}@example.edu`.toLowerCase(), daliMember: { create: {} } },
  });
  return u.id;
}

const version = async (versionNumber: number, docId = documentId) =>
  (
    await prisma.signingDocumentVersion.create({
      data: { documentId: docId, versionNumber, body: BODY, roles: ["member"], publishedAt: new Date(), createdById: core },
    })
  ).id;

async function activate(versionId: string, note?: string) {
  const r = await activateVersion({ documentId, versionId, userId: core, termId, note });
  if ("error" in r) throw new Error(r.error);
  return r.bindingId;
}
const sign = (bindingId: string, signerUserId: string) =>
  recordSignature({ bindingId, signerUserId, fieldValues: {}, request, sendReceipt: false });
const inbox = (recipientUserId: string) =>
  prisma.notification.findMany({ where: { recipientUserId }, orderBy: { createdAt: "asc" } });
const rescind = (bindingId: string, note?: string) => rescindBinding({ documentId, bindingId, note, userId: core });

beforeEach(async () => {
  core = await member("Grace");
  ada = await member("Ada");
  alan = await member("Alan");
  const now = Date.now();
  termId = (
    await prisma.term.create({
      data: { code: "27W", year: 2027, season: "W", sortKey: 20271, startDate: new Date(now - 86_400_000), endDate: new Date(now + 60 * 86_400_000) },
    })
  ).id;
  const group = await prisma.groupDefinition.create({
    data: { name: "Signers", type: "Static", createdById: core, staticMemberIds: [ada, alan] },
  });
  documentId = (
    await prisma.signingDocument.create({
      data: { name: "Mentor Agreement", slug: "mentor", gateScope: "App", audience: "Group", audienceGroupId: group.id, cadence: "PerTerm" },
    })
  ).id;
  v1 = await version(1);
});

describe("rescindBinding (real database)", () => {
  it("closes the agreement, clears the request and tells signers and non-signers apart", async () => {
    const b = await activate(v1);
    expect(await listOutstandingBindings(alan)).toHaveLength(1);
    expect(await sign(b, ada)).toEqual({ ok: true });

    expect(await rescind(b, "  The stipend had a typo. ")).toEqual({ ok: true, notified: 2 });

    expect(await listOutstandingBindings(alan)).toEqual([]);
    expect(await sign(b, alan)).toEqual({ ok: false, error: CLOSED_MESSAGE.rescinded });
    expect(await prisma.signingSignature.count()).toBe(1);

    const [ask, withdrawn] = await inbox(alan);
    expect(ask!.readAt).not.toBeNull();
    expect(withdrawn).toMatchObject({
      eventType: "document.withdrawn",
      title: "Mentor Agreement was withdrawn",
      body: "You don't need to sign it. If a corrected version is needed, you'll get a new request. Reason: The stipend had a typo.",
      isTodo: false,
    });
    const signed = (await inbox(ada)).at(-1)!;
    expect(signed.body).toContain("Your signed copy is kept in DALI OS.");
    expect(await inbox(core)).toEqual([]);
    const emails = await prisma.outboundMessage.findMany({ where: { eventType: "document.withdrawn" } });
    expect(emails.map((e) => e.recipientUserId).sort()).toEqual([ada, alan].sort());
    expect(await prisma.auditLog.count({ where: { action: "signing.rescind", targetId: b } })).toBe(1);
  });

  it("leaves out the reason when there is none", async () => {
    const b = await activate(v1);
    await rescind(b, "   ");
    expect((await inbox(alan)).at(-1)!.body).toMatch(/new request\.$/);
  });

  it("only rescinds once when two people do it together", async () => {
    const b = await activate(v1);
    const results = await Promise.all([rescind(b), rescind(b)]);
    expect(results.filter((r) => "ok" in r)).toHaveLength(1);
    expect(await prisma.notification.count({ where: { eventType: "document.withdrawn" } })).toBe(2);
  });

  it("sends no reminders for a rescinded agreement", async () => {
    const b = await activate(v1);
    await rescind(b);
    const before = await prisma.notification.count();
    await notifySignRequest(b, { force: true });
    expect(await prisma.notification.count()).toBe(before);
  });

  it("refuses another document's binding, a hiring cycle's and a partner contract's", async () => {
    const b = await activate(v1);
    expect(await rescindBinding({ documentId: "other", bindingId: b, userId: core })).toEqual({ error: "Agreement not found." });
    for (const scopeKey of ["cycle:c1", "partner-app:a1"]) {
      await prisma.signingBinding.update({ where: { id: b }, data: { scopeKey } });
      expect(await rescind(b)).toHaveProperty("error");
    }
    expect((await prisma.signingBinding.findUniqueOrThrow({ where: { id: b } })).rescindedAt).toBeNull();
  });
});

describe("reissuing (real database)", () => {
  it("asks everyone again when the same version goes back in force, once", async () => {
    const b = await activate(v1);
    await rescind(b);
    expect(await activate(v1)).toBe(b);
    await activate(v1);
    const requests = (await inbox(alan)).filter((n) => n.eventType === "document.sign_request");
    expect(requests).toHaveLength(2);
    expect(requests[1]).toMatchObject({ title: "You have a new document to sign", readAt: null });
    expect(await sign(b, alan)).toEqual({ ok: true });
  });

  it("tells people who dealt with the earlier version that it was updated", async () => {
    const b = await activate(v1);
    await sign(b, ada);
    await activate(await version(2), "Fixed the stipend.");
    for (const id of [ada, alan]) {
      const open = (await inbox(id)).filter((n) => !n.readAt);
      expect(open).toHaveLength(1);
      expect(open[0]).toMatchObject({
        title: "Mentor Agreement was updated, please sign the new version",
        body: "This replaces the version you were asked to sign before. Reason: Fixed the stipend.",
      });
    }
  });

  it("sends the usual request to someone who joins the audience with the new version", async () => {
    await activate(v1);
    const group = (await prisma.signingDocument.findUniqueOrThrow({ where: { id: documentId } })).audienceGroupId!;
    await prisma.groupDefinition.update({ where: { id: group }, data: { staticMemberIds: { push: core } } });
    await activate(await version(2));
    expect((await inbox(core)).map((n) => n.title)).toEqual(["You have a new document to sign"]);
  });

  it("skips a rescinded version in Issue all, the console and next term's job until it is corrected", async () => {
    const b = await activate(v1);
    await rescind(b);
    expect((await previewTermIssue({ termId })).items).toEqual([]);
    expect(await issueTermAgreements({ documentIds: [documentId], userId: core, termId })).toEqual({ issued: 0, errors: [] });
    expect((await getAgreementsOverview({ termId })).agreements[0]).toMatchObject({ rescinded: true, needsActivation: false, bindings: [] });

    await version(2);
    expect((await getAgreementsOverview({ termId })).agreements[0]).toMatchObject({ rescinded: true, needsActivation: true });
    expect((await previewTermIssue({ termId })).items).toHaveLength(1);

    await prisma.signingBinding.update({ where: { id: b }, data: { scopeKey: "term:past" } });
    await runSigningIssuance({} as never);
    expect(await prisma.signingBinding.count()).toBe(1);

    await prisma.signingBinding.update({ where: { id: b }, data: { scopeKey: `term:${termId}` } });
    expect(await issueTermAgreements({ documentIds: [documentId], userId: core, termId })).toEqual({ issued: 1, errors: [] });
    expect((await getAgreementsOverview({ termId })).agreements[0]).toMatchObject({ rescinded: false, needsActivation: false });
  });
});

describe("archived agreements (real database)", () => {
  it("refuse member signatures but still take hiring cycle and partner ones", async () => {
    const b = await activate(v1);
    await setSigningDocumentArchived({ documentId, archived: true, actorId: core });
    expect(await sign(b, ada)).toEqual({ ok: false, error: CLOSED_MESSAGE.archived });
    await prisma.signingBinding.update({ where: { id: b }, data: { scopeKey: "cycle:c1" } });
    expect(await sign(b, ada)).toEqual({ ok: true });
  });
});

describe("withdrawPartnerContract (real database)", () => {
  async function sent() {
    const partner = await prisma.user.create({ data: { firstName: "Pat", lastName: "Ner" } });
    const contact = await prisma.partnerContact.create({ data: { name: "Pat", email: "pat@acme.test", userId: partner.id } });
    const app = await prisma.partnerApplication.create({ data: { title: "Kiosk", applicantContactId: contact.id } as never });
    const r = await sendPartnerContract({ applicationId: app.id, documentId, actorUserId: core });
    if ("error" in r) throw new Error(r.error);
    return { appId: app.id, bindingId: r.bindingId, partnerId: partner.id };
  }

  it("closes the contract, emails the partner and lets a corrected one go out", async () => {
    const s = await sent();
    expect(await withdrawPartnerContract({ applicationId: s.appId, actorUserId: core })).toEqual({ ok: true });
    expect((await partnerContractStatus(s.appId)).state).toBe("NotSent");
    expect(await sign(s.bindingId, s.partnerId)).toEqual({ ok: false, error: CLOSED_MESSAGE.rescinded });
    expect(await prisma.outboundMessage.findMany({ where: { eventType: "partner.contract_withdrawn" } })).toMatchObject([
      { target: "pat@acme.test", subject: "Your DALI contract was withdrawn" },
    ]);
    expect(await prisma.partnerActivity.count({ where: { type: "ContractWithdrawn" } })).toBe(1);

    await version(2);
    await sendPartnerContract({ applicationId: s.appId, documentId, actorUserId: core });
    expect((await partnerContractStatus(s.appId)).state).toBe("Sent");
    expect(await sign(s.bindingId, s.partnerId)).toEqual({ ok: true });
  });

  it("refuses once the partner has signed, and when nothing was sent", async () => {
    const s = await sent();
    await sign(s.bindingId, s.partnerId);
    expect(await withdrawPartnerContract({ applicationId: s.appId, actorUserId: core })).toHaveProperty("error");
    expect((await partnerContractStatus(s.appId)).state).toBe("Signed");
    await prisma.partnerApplication.update({ where: { id: s.appId }, data: { contractBindingId: null } });
    expect(await withdrawPartnerContract({ applicationId: s.appId, actorUserId: core })).toEqual({ error: "There's no contract to withdraw." });
  });
});
