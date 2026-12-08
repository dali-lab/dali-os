import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/collab/versions.server", () => ({ nameCollabVersion: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/partners/lib/partner-emails.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn().mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 }) }));
vi.mock("~/partners/lib/partner-notify.server", () => ({ partnerNotifyRecipients: vi.fn().mockResolvedValue([]) }));

import { createHash } from "node:crypto";
import { nameCollabVersion } from "~/collab/versions.server";
import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { notify } from "~/lib/notify.server";
import { partnerNotifyRecipients } from "~/partners/lib/partner-notify.server";
import { sendSowSharedEmail } from "~/partners/lib/partner-emails.server";
import {
  setSowState,
  sowApprovalStatus,
  handleSowIntent,
  listOrgFinance,
  upsertInvoice,
  setInvoiceStatus,
} from "~/partners/lib/partner-finance.server";

const db = prisma as unknown as Record<string, any>;
const APP_ID = "app-1";
const ORG_ID = "org-1";

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.partnerActivity.create.mockResolvedValue({});
  db.partnerApplication.updateMany.mockResolvedValue({ count: 1 });
  db.partnerApplication.update.mockResolvedValue({});
});

const bytes = (text: string) => Buffer.from(text);
const hashOf = (text: string) => createHash("sha256").update(bytes(text)).digest("base64url");
const appRow = (sowState: string, extra: Record<string, unknown> = {}) => ({
  sowState,
  title: "Gallery Kiosk",
  piUserId: "pi-1",
  applicantContact: { name: "Ada", email: "ada@acme.com" },
  ...extra,
});

describe("setSowState", () => {
  it("Draft -> Shared emails the partner and logs, without recording an approval", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Draft"));

    const result = await setSowState({ applicationId: APP_ID, to: "Shared", actorUserId: "core-1" });

    expect(result).toEqual({ ok: true });
    expect(db.partnerApplication.update).toHaveBeenCalledWith({
      where: { id: APP_ID },
      data: { sowState: "Shared" },
    });
    expect(sendSowSharedEmail).toHaveBeenCalledWith("ada@acme.com", "Ada", APP_ID, "core-1");
    expect(db.partnerActivity.create).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.sow.state.changed",
      entityId: APP_ID,
      actor: { kind: "member", userId: "core-1" },
      data: { from: "Draft", to: "Shared" },
      request: undefined,
    });
  });

  it("sends the partner email only after the transaction commits, and not at all when the write throws", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Draft"));
    let sentInside = false;
    db.partnerApplication.update.mockImplementation(async () => {
      sentInside = vi.mocked(sendSowSharedEmail).mock.calls.length > 0;
    });
    await setSowState({ applicationId: APP_ID, to: "Shared", actorUserId: "core-1" });
    expect(sentInside).toBe(false);
    expect(sendSowSharedEmail).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    db.partnerApplication.update.mockRejectedValue(new Error("boom"));
    await expect(setSowState({ applicationId: APP_ID, to: "Shared", actorUserId: "core-1" })).rejects.toThrow("boom");
    expect(sendSowSharedEmail).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Draft"));
    const tx: Record<string, any> = { ...db, id: "tx" };
    tx.partnerApplication = { ...db.partnerApplication, update: vi.fn().mockResolvedValue({}) };
    db.$transaction = vi.fn();
    await setSowState({ applicationId: APP_ID, to: "Shared", actorUserId: "core-1" }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.partnerApplication.update).toHaveBeenCalled();
    expect(vi.mocked(emit).mock.calls[0][0]).toBe(tx);
  });

  it("emits nothing for an invalid transition", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Draft"));
    await setSowState({ applicationId: APP_ID, to: "Accepted", actorUserId: "core-1" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("Shared -> Accepted records approver, time and doc hash, names the snapshot, and logs", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Shared"));
    db.collabDocument.findUnique.mockResolvedValue({ state: bytes("v1") });
    db.collabDocumentVersion.findFirst.mockResolvedValue({ id: "snap-1" });
    db.partnerContact.findUnique.mockResolvedValue(null);

    const result = await setSowState({ applicationId: APP_ID, to: "Accepted", actorUserId: "user-9" });

    expect(result).toEqual({ ok: true });
    expect(db.collabDocument.findUnique).toHaveBeenCalledWith({
      where: { name: `partnersow:${APP_ID}:body` },
      select: { state: true },
    });
    expect(db.partnerApplication.update).toHaveBeenCalledWith({
      where: { id: APP_ID },
      data: {
        sowState: "Accepted",
        sowApprovedAt: expect.any(Date),
        sowApprovedByUserId: "user-9",
        sowApprovedStateHash: hashOf("v1"),
      },
    });
    expect(nameCollabVersion).toHaveBeenCalledWith({
      versionId: "snap-1",
      documentName: expect.stringMatching(/^partnersow:.+:body$/),
      label: expect.stringContaining("Approved"),
    }, expect.anything());
    expect(sendSowSharedEmail).not.toHaveBeenCalled();
  });

  it("stores a null hash when the SOW has no doc row", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Shared"));
    db.collabDocument.findUnique.mockResolvedValue(null);
    db.partnerContact.findUnique.mockResolvedValue(null);

    await setSowState({ applicationId: APP_ID, to: "Accepted", actorUserId: "user-9" });
    expect(db.partnerApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ sowApprovedStateHash: null }) }),
    );
  });

  it("allows re-approving an Accepted SOW and refreshes the approval fields", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Accepted"));
    db.collabDocument.findUnique.mockResolvedValue({ state: bytes("v2") });
    db.partnerContact.findUnique.mockResolvedValue(null);

    const result = await setSowState({ applicationId: APP_ID, to: "Accepted", actorUserId: "user-9" });

    expect(result).toEqual({ ok: true });
    expect(db.partnerApplication.update).toHaveBeenCalledWith({
      where: { id: APP_ID },
      data: expect.objectContaining({ sowApprovedStateHash: hashOf("v2"), sowApprovedByUserId: "user-9" }),
    });
  });

  it("notifies the PI when a partner approves", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Shared"));
    db.collabDocument.findUnique.mockResolvedValue(null);
    db.partnerContact.findUnique.mockResolvedValue({ id: "contact-1" });

    await setSowState({ applicationId: APP_ID, to: "Accepted", actorUserId: "user-9" });

    expect(db.partnerContact.findUnique).toHaveBeenCalledWith({
      where: { userId: "user-9" },
      select: { id: true },
    });
    expect(notify).toHaveBeenCalledWith({
      eventType: "partner.sow_approved",
      message: expect.objectContaining({ link: `/core/partners/applications/${APP_ID}` }),
      recipients: [{ userId: "pi-1" }],
    });
  });

  it("falls back to every Core recipient when there is no PI", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Shared", { piUserId: null }));
    db.collabDocument.findUnique.mockResolvedValue(null);
    db.partnerContact.findUnique.mockResolvedValue({ id: "contact-1" });
    vi.mocked(partnerNotifyRecipients).mockResolvedValue(["core-1", "core-2"]);

    await setSowState({ applicationId: APP_ID, to: "Accepted", actorUserId: "user-9" });

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ recipients: [{ userId: "core-1" }, { userId: "core-2" }] }),
    );
  });

  it("does not notify when Core approves", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Shared"));
    db.collabDocument.findUnique.mockResolvedValue(null);
    db.partnerContact.findUnique.mockResolvedValue(null);

    await setSowState({ applicationId: APP_ID, to: "Accepted", actorUserId: "core-1" });
    expect(notify).not.toHaveBeenCalled();
  });

  it("is a no-op when there is no snapshot to label yet", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Shared"));
    db.collabDocumentVersion.findFirst.mockResolvedValue(null);
    db.collabDocument.findUnique.mockResolvedValue(null);
    db.partnerContact.findUnique.mockResolvedValue(null);

    await setSowState({ applicationId: APP_ID, to: "Accepted", actorUserId: "core-1" });
    expect(db.collabDocumentVersion.update).not.toHaveBeenCalled();
  });

  it("Accepted -> Draft (Core revert) clears the approval without emailing or snapshotting", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(appRow("Accepted"));

    const result = await setSowState({ applicationId: APP_ID, to: "Draft", actorUserId: "core-1" });
    expect(result).toEqual({ ok: true });
    expect(db.partnerApplication.update).toHaveBeenCalledWith({
      where: { id: APP_ID },
      data: { sowState: "Draft", sowApprovedAt: null, sowApprovedByUserId: null, sowApprovedStateHash: null },
    });
    expect(sendSowSharedEmail).not.toHaveBeenCalled();
    expect(db.collabDocumentVersion.update).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("rejects an invalid transition (Draft -> Accepted)", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      sowState: "Draft",
      applicantContact: { name: "Ada", email: "ada@acme.com" },
    });

    const result = await setSowState({ applicationId: APP_ID, to: "Accepted", actorUserId: "core-1" });
    expect(result).toEqual({ error: "Can't move the statement of work from Draft to Accepted." });
    expect(db.partnerApplication.update).not.toHaveBeenCalled();
  });

  it("rejects an invalid transition (Shared -> Draft)", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      sowState: "Shared",
      applicantContact: { name: "Ada", email: "ada@acme.com" },
    });

    const result = await setSowState({ applicationId: APP_ID, to: "Draft", actorUserId: "core-1" });
    expect(result).toEqual({ error: "Can't move the statement of work from Shared to Draft." });
  });

  it("is a no-op success when already in the target state", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      sowState: "Shared",
      applicantContact: { name: "Ada", email: "ada@acme.com" },
    });
    const result = await setSowState({ applicationId: APP_ID, to: "Shared", actorUserId: "core-1" });
    expect(result).toEqual({ ok: true });
    expect(db.partnerApplication.update).not.toHaveBeenCalled();
  });

  it("errors when the application does not exist", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(null);
    const result = await setSowState({ applicationId: APP_ID, to: "Shared", actorUserId: "core-1" });
    expect(result).toEqual({ error: "Application not found." });
  });
});

describe("sowApprovalStatus", () => {
  it("reports nothing approved before any approval", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      sowApprovedAt: null,
      sowApprovedByUserId: null,
      sowApprovedStateHash: null,
    });
    expect(await sowApprovalStatus(APP_ID)).toEqual({
      approvedAt: null,
      approvedByName: null,
      editedSinceApproval: false,
    });
  });

  it("is not edited while the doc still hashes to the approved state", async () => {
    const approvedAt = new Date("2026-12-01T12:00:00Z");
    db.partnerApplication.findUnique.mockResolvedValue({
      sowApprovedAt: approvedAt,
      sowApprovedByUserId: "user-9",
      sowApprovedStateHash: hashOf("v1"),
    });
    db.user.findUnique.mockResolvedValue({ firstName: "Ada", lastName: "Lovelace" });
    db.collabDocument.findUnique.mockResolvedValue({ state: bytes("v1") });
    expect(await sowApprovalStatus(APP_ID)).toEqual({
      approvedAt,
      approvedByName: "Ada Lovelace",
      editedSinceApproval: false,
    });
  });

  it("is edited once the doc state differs from the approved hash", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      sowApprovedAt: new Date(),
      sowApprovedByUserId: null,
      sowApprovedStateHash: hashOf("v1"),
    });
    db.collabDocument.findUnique.mockResolvedValue({ state: bytes("v2") });
    const status = await sowApprovalStatus(APP_ID);
    expect(status.editedSinceApproval).toBe(true);
    expect(status.approvedByName).toBeNull();
  });

  it("is not edited when approved with no doc and still none", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      sowApprovedAt: new Date(),
      sowApprovedByUserId: null,
      sowApprovedStateHash: null,
    });
    db.collabDocument.findUnique.mockResolvedValue(null);
    expect((await sowApprovalStatus(APP_ID)).editedSinceApproval).toBe(false);
  });
});

describe("handleSowIntent", () => {
  it("rejects an invalid `to` value", async () => {
    const fd = new FormData();
    fd.set("to", "Bogus");
    const result = await handleSowIntent(fd, { applicationId: APP_ID, actorUserId: "core-1" });
    expect(result).toEqual({ error: "Invalid statement-of-work state." });
  });

  it("delegates to setSowState", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      sowState: "Draft",
      applicantContact: { name: "Ada", email: "ada@acme.com" },
    });
    const fd = new FormData();
    fd.set("to", "Shared");
    const result = await handleSowIntent(fd, { applicationId: APP_ID, actorUserId: "core-1" });
    expect(result).toEqual({ ok: true });
  });
});

describe("listOrgFinance", () => {
  it("assembles deal terms, chart strings, invoices, and outstanding total", async () => {
    db.partnerApplication.findMany.mockResolvedValue([
      { id: APP_ID, title: "Gallery Kiosk", fundingType: "DALI_GL", feeCents: 500000 },
    ]);
    db.projectPartner.findMany.mockResolvedValue([
      { projectId: "proj-1", project: { name: "Gallery Kiosk Build" } },
    ]);
    db.partnerInvoice.findMany.mockResolvedValue([
      {
        id: "inv-1",
        applicationId: APP_ID,
        projectId: "proj-1",
        amountCents: 100000,
        status: "Issued",
        issuedAt: new Date("2026-09-01T00:00:00Z"),
        dueAt: new Date("2026-10-01T00:00:00Z"),
        paidAt: null,
        reference: "INV-001",
        note: null,
      },
      {
        id: "inv-2",
        applicationId: APP_ID,
        projectId: "proj-1",
        amountCents: 200000,
        status: "Paid",
        issuedAt: new Date("2026-08-01T00:00:00Z"),
        dueAt: new Date("2026-09-01T00:00:00Z"),
        paidAt: new Date("2026-08-15T00:00:00Z"),
        reference: "INV-000",
        note: null,
      },
    ]);
    db.projectChartString.findMany.mockResolvedValue([
      {
        id: "cs-1",
        raw: "330-128512-4000",
        normalized: "330-128512-4000",
        type: "GL",
        fundingType: "DALI_GL",
        projectId: "proj-1",
        term: { code: "26F", sortKey: 10 },
      },
    ]);

    const finance = await listOrgFinance(ORG_ID);

    expect(finance.fundingByApplication).toEqual([
      { applicationId: APP_ID, title: "Gallery Kiosk", fundingType: "DALI_GL", feeCents: 500000 },
    ]);
    expect(finance.chartStrings).toEqual([
      {
        id: "cs-1",
        raw: "330-128512-4000",
        normalized: "330-128512-4000",
        type: "GL",
        fundingType: "DALI_GL",
        termCode: "26F",
        projectName: "Gallery Kiosk Build",
      },
    ]);
    expect(finance.invoices).toHaveLength(2);
    // Only the Issued invoice counts toward outstanding — Paid is settled.
    expect(finance.outstandingCents).toBe(100000);
  });

  it("skips the chart-string query when the org has no linked projects", async () => {
    db.partnerApplication.findMany.mockResolvedValue([]);
    db.projectPartner.findMany.mockResolvedValue([]);
    db.partnerInvoice.findMany.mockResolvedValue([]);

    const finance = await listOrgFinance(ORG_ID);
    expect(db.projectChartString.findMany).not.toHaveBeenCalled();
    expect(finance.chartStrings).toEqual([]);
    expect(finance.outstandingCents).toBe(0);
  });
});

describe("upsertInvoice", () => {
  it("creates a new invoice for the org", async () => {
    db.partnerInvoice.create.mockResolvedValue({ id: "inv-1" });
    const result = await upsertInvoice({
      orgId: ORG_ID,
      amountCents: 150000,
      reference: "INV-001",
    }, { actorUserId: "core-1" });
    expect(result).toEqual({ id: "inv-1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.invoice.created",
      entityId: "inv-1",
      actor: { kind: "member", userId: "core-1" },
      data: { orgId: ORG_ID, amountCents: 150000 },
      request: undefined,
    });
    expect(db.partnerInvoice.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ orgId: ORG_ID, amountCents: 150000 }) }),
    );
  });

  it("updates an existing invoice by id", async () => {
    db.partnerInvoice.update.mockResolvedValue({ id: "inv-1", orgId: ORG_ID });
    const result = await upsertInvoice({ id: "inv-1", orgId: ORG_ID, amountCents: 200000 }, { actorUserId: "core-1" });
    expect(result).toEqual({ id: "inv-1" });
    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({
      type: "partner.invoice.updated",
      entityId: "inv-1",
      data: { orgId: ORG_ID, amountCents: 200000 },
    });
    expect(db.partnerInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "inv-1" } }),
    );
    expect(db.partnerInvoice.create).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.partnerInvoice.create.mockRejectedValue(new Error("boom"));
    await expect(upsertInvoice({ orgId: ORG_ID, amountCents: 1 }, { actorUserId: "core-1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("setInvoiceStatus", () => {
  it("logs InvoiceIssued and stamps issuedAt the first time it's issued", async () => {
    db.partnerInvoice.findUnique.mockResolvedValue({
      orgId: ORG_ID,
      applicationId: APP_ID,
      status: "Draft",
      issuedAt: null,
      paidAt: null,
    });
    db.partnerInvoice.update.mockResolvedValue({});

    const result = await setInvoiceStatus({ invoiceId: "inv-1", status: "Issued", actorUserId: "core-1" });
    expect(result).toEqual({ ok: true });
    expect(db.partnerInvoice.update).toHaveBeenCalledWith({
      where: { id: "inv-1" },
      data: { status: "Issued", issuedAt: expect.any(Date) },
    });
    expect(db.partnerActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: "InvoiceIssued" }) }),
    );
  });

  it("logs InvoicePaid and stamps paidAt", async () => {
    db.partnerInvoice.findUnique.mockResolvedValue({
      orgId: ORG_ID,
      applicationId: APP_ID,
      status: "Issued",
      issuedAt: new Date(),
      paidAt: null,
    });
    db.partnerInvoice.update.mockResolvedValue({});

    const result = await setInvoiceStatus({ invoiceId: "inv-1", status: "Paid", actorUserId: "core-1" });
    expect(result).toEqual({ ok: true });
    expect(db.partnerActivity.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: "InvoicePaid" }) }),
    );
  });

  it("does not re-log when the status is unchanged", async () => {
    db.partnerInvoice.findUnique.mockResolvedValue({
      orgId: ORG_ID,
      applicationId: APP_ID,
      status: "Paid",
      issuedAt: new Date(),
      paidAt: new Date(),
    });
    db.partnerInvoice.update.mockResolvedValue({});

    await setInvoiceStatus({ invoiceId: "inv-1", status: "Paid", actorUserId: "core-1" });
    expect(db.partnerActivity.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits partner.invoice.status.changed with the old and new status", async () => {
    db.partnerInvoice.findUnique.mockResolvedValue({
      orgId: ORG_ID,
      applicationId: APP_ID,
      status: "Issued",
      issuedAt: new Date(),
      paidAt: null,
    });
    db.partnerInvoice.update.mockResolvedValue({});
    const request = new Request("https://x.test");
    await setInvoiceStatus({ invoiceId: "inv-1", status: "Paid", actorUserId: "core-1", request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "partner.invoice.status.changed",
      entityId: "inv-1",
      actor: { kind: "member", userId: "core-1" },
      data: { orgId: ORG_ID, from: "Issued", to: "Paid" },
      request,
    });
  });

  it("errors when the invoice does not exist", async () => {
    db.partnerInvoice.findUnique.mockResolvedValue(null);
    const result = await setInvoiceStatus({ invoiceId: "nope", status: "Paid", actorUserId: "core-1" });
    expect(result).toEqual({ error: "Invoice not found." });
  });
});
