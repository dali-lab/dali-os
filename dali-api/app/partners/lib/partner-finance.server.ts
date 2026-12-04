// SOW state transitions and org-level finance (chart strings, deal terms,
// invoices) for the Partner CRM. See specs/partner-crm.md §10.

import { nameCollabVersion } from "~/collab/versions.server";
import { createHash } from "node:crypto";
import { prisma } from "~/lib/db.server";
import { afterCommit, emit, memberActor, SYSTEM, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { notify } from "~/lib/notify.server";
import { partnerNotifyRecipients } from "./partner-notify.server";
import type { PartnerSowState, PartnerInvoiceStatus, ProjectFundingType } from "~/generated/prisma/enums";
import { logPartnerActivity } from "./partner-activity.server";
import { sendSowSharedEmail } from "./partner-emails.server";

// ─── SOW state ──────────────────────────────────────────────────────────────

const SOW_TRANSITIONS: Record<PartnerSowState, PartnerSowState[]> = {
  Draft: ["Shared"],
  Shared: ["Accepted"],
  Accepted: ["Accepted", "Draft"],
};

const sowDocName = (applicationId: string) => `partnersow:${applicationId}:body`;

async function currentSowStateHash(applicationId: string): Promise<string | null> {
  const doc = await prisma.collabDocument.findUnique({
    where: { name: sowDocName(applicationId) },
    select: { state: true },
  });
  return doc ? createHash("sha256").update(doc.state).digest("base64url") : null;
}

async function nameLatestSowSnapshot(db: EventTx, applicationId: string, label: string): Promise<void> {
  const latest = await db.collabDocumentVersion.findFirst({
    where: { name: sowDocName(applicationId) },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (latest) {
    await nameCollabVersion({ versionId: latest.id, documentName: sowDocName(applicationId), label }, db);
  }
}

export type SowApprovalStatus = {
  approvedAt: Date | null;
  approvedByName: string | null;
  editedSinceApproval: boolean;
};

export async function sowApprovalStatus(applicationId: string): Promise<SowApprovalStatus> {
  const app = await prisma.partnerApplication.findUnique({
    where: { id: applicationId },
    select: { sowApprovedAt: true, sowApprovedByUserId: true, sowApprovedStateHash: true },
  });
  if (!app?.sowApprovedAt) return { approvedAt: null, approvedByName: null, editedSinceApproval: false };

  const [user, hash] = await Promise.all([
    app.sowApprovedByUserId
      ? prisma.user.findUnique({
          where: { id: app.sowApprovedByUserId },
          select: { firstName: true, lastName: true },
        })
      : null,
    currentSowStateHash(applicationId),
  ]);
  const name = user ? [user.firstName, user.lastName].filter(Boolean).join(" ") : "";
  return {
    approvedAt: app.sowApprovedAt,
    approvedByName: name || null,
    editedSinceApproval: hash !== app.sowApprovedStateHash,
  };
}

export type SetSowStateResult = { ok: true } | { error: string };

/**
 * Move an application's SOW state. Draft→Shared emails the partner; Shared→Accepted
 * and Accepted→Accepted (re-approve after edits) record the approver and the doc
 * hash, name a snapshot and tell the PI; Accepted→Draft (Core reverting) clears the
 * approval. Any other transition is rejected.
 */
export async function setSowState(
  args: {
    applicationId: string;
    to: PartnerSowState;
    actorUserId: string | null;
    request?: Request;
  },
  tx?: EventTx,
): Promise<SetSowStateResult> {
  const app = await prisma.partnerApplication.findUnique({
    where: { id: args.applicationId },
    select: {
      sowState: true,
      title: true,
      piUserId: true,
      applicantContact: { select: { name: true, email: true } },
    },
  });
  if (!app) return { error: "Application not found." };

  const from = app.sowState;
  if (from === args.to && from !== "Accepted") return { ok: true };
  if (!SOW_TRANSITIONS[from].includes(args.to)) {
    return { error: `Can't move the statement of work from ${from} to ${args.to}.` };
  }

  const approving = args.to === "Accepted";
  const stateHash = approving ? await currentSowStateHash(args.applicationId) : null;
  const approvedFromPartner =
    approving && args.actorUserId
      ? (await prisma.partnerContact.findUnique({ where: { userId: args.actorUserId }, select: { id: true } })) !== null
      : false;
  const today = new Date().toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  await withEventsTx(tx, async (db) => {
    await db.partnerApplication.update({
      where: { id: args.applicationId },
      data: {
        sowState: args.to,
        ...(approving
          ? { sowApprovedAt: new Date(), sowApprovedByUserId: args.actorUserId, sowApprovedStateHash: stateHash }
          : {}),
        ...(args.to === "Draft"
          ? { sowApprovedAt: null, sowApprovedByUserId: null, sowApprovedStateHash: null }
          : {}),
      },
    });

    if (from === "Draft" && args.to === "Shared") {
      await logPartnerActivity(db, {
        applicationId: args.applicationId,
        actorUserId: args.actorUserId,
        type: "Note",
        body: "Shared the statement of work with the partner.",
      });
    } else if (approving) {
      await nameLatestSowSnapshot(db, args.applicationId, `Approved ${today}`);
      await logPartnerActivity(db, {
        applicationId: args.applicationId,
        actorUserId: args.actorUserId,
        type: "Note",
        body: from === "Accepted" ? "Approved the statement of work again after changes." : "Approved the statement of work.",
      });
    } else if (from === "Accepted" && args.to === "Draft") {
      await logPartnerActivity(db, {
        applicationId: args.applicationId,
        actorUserId: args.actorUserId,
        type: "Note",
        body: "Reverted the statement of work to draft.",
      });
    }

    await emit(db, {
      type: "partner.sow.state.changed",
      entityId: args.applicationId,
      actor: args.actorUserId ? memberActor(args.actorUserId) : SYSTEM,
      data: { from, to: args.to },
      request: args.request,
    });
  });

  afterCommit(() => {
    void (async () => {
      try {
        if (from === "Draft" && args.to === "Shared" && app.applicantContact?.email) {
          await sendSowSharedEmail(
            app.applicantContact.email,
            app.applicantContact.name,
            args.applicationId,
            args.actorUserId,
          );
        } else if (approvedFromPartner) {
          await notifyPiOfSowApproval(args.applicationId, app);
        }
      } catch (err) {
        console.error("[partner-finance] sow side effect failed", err);
      }
    })();
  });

  return { ok: true };
}

async function notifyPiOfSowApproval(
  applicationId: string,
  app: { title: string; piUserId: string | null },
): Promise<void> {
  const recipients = app.piUserId ? [app.piUserId] : await partnerNotifyRecipients();
  if (recipients.length === 0) return;
  await notify({
    eventType: "partner.sow_approved",
    message: {
      title: "A partner approved the statement of work",
      body: app.title,
      link: `/core/partners/applications/${applicationId}`,
    },
    recipients: recipients.map((userId) => ({ userId })),
  });
}

/** Intent name: "sow-state". Fields: to (Draft|Shared|Accepted). */
export async function handleSowIntent(
  formData: FormData,
  ctx: { applicationId: string; actorUserId: string | null; request?: Request },
): Promise<{ error: string } | { ok: true }> {
  const to = formData.get("to");
  if (to !== "Draft" && to !== "Shared" && to !== "Accepted") {
    return { error: "Invalid statement-of-work state." };
  }
  return setSowState({ applicationId: ctx.applicationId, to, actorUserId: ctx.actorUserId, request: ctx.request });
}

// ─── Org finance ────────────────────────────────────────────────────────────

export interface OrgFinance {
  fundingByApplication: {
    applicationId: string;
    title: string;
    fundingType: ProjectFundingType | null;
    feeCents: number | null;
  }[];
  chartStrings: {
    id: string;
    raw: string;
    normalized: string;
    type: string;
    fundingType: ProjectFundingType | null;
    termCode: string;
    projectName: string;
  }[];
  invoices: {
    id: string;
    applicationId: string | null;
    projectId: string | null;
    amountCents: number;
    status: PartnerInvoiceStatus;
    issuedAt: string | null;
    dueAt: string | null;
    paidAt: string | null;
    reference: string | null;
    note: string | null;
  }[];
  outstandingCents: number;
}

/** Deal terms, chart strings (via ProjectPartner → ProjectChartString), and invoices for one org. */
export async function listOrgFinance(orgId: string): Promise<OrgFinance> {
  const [applications, partnerProjects, invoices] = await Promise.all([
    prisma.partnerApplication.findMany({
      where: { partnerOrgId: orgId, stage: "Accepted" },
      select: { id: true, title: true, fundingType: true, feeCents: true },
    }),
    prisma.projectPartner.findMany({
      where: { partnerOrgId: orgId },
      select: { projectId: true, project: { select: { name: true } } },
    }),
    prisma.partnerInvoice.findMany({
      where: { orgId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        applicationId: true,
        projectId: true,
        amountCents: true,
        status: true,
        issuedAt: true,
        dueAt: true,
        paidAt: true,
        reference: true,
        note: true,
      },
    }),
  ]);

  const projectIds = [...new Set(partnerProjects.map((p) => p.projectId))];
  const projectNameById = new Map(partnerProjects.map((p) => [p.projectId, p.project.name]));
  const chartStringRows = projectIds.length
    ? await prisma.projectChartString.findMany({
        where: { projectId: { in: projectIds }, isCurrent: true },
        select: {
          id: true,
          raw: true,
          normalized: true,
          type: true,
          fundingType: true,
          projectId: true,
          term: { select: { code: true, sortKey: true } },
        },
      })
    : [];

  const chartStrings = chartStringRows
    .sort((a, b) => b.term.sortKey - a.term.sortKey)
    .map((r) => ({
      id: r.id,
      raw: r.raw,
      normalized: r.normalized,
      type: r.type,
      fundingType: r.fundingType,
      termCode: r.term.code,
      projectName: projectNameById.get(r.projectId ?? "") ?? "",
    }));

  const outstandingCents = invoices
    .filter((i) => i.status === "Issued")
    .reduce((sum, i) => sum + i.amountCents, 0);

  return {
    fundingByApplication: applications.map((a) => ({
      applicationId: a.id,
      title: a.title,
      fundingType: a.fundingType,
      feeCents: a.feeCents,
    })),
    chartStrings,
    invoices: invoices.map((i) => ({
      id: i.id,
      applicationId: i.applicationId,
      projectId: i.projectId,
      amountCents: i.amountCents,
      status: i.status,
      issuedAt: i.issuedAt?.toISOString() ?? null,
      dueAt: i.dueAt?.toISOString() ?? null,
      paidAt: i.paidAt?.toISOString() ?? null,
      reference: i.reference,
      note: i.note,
    })),
    outstandingCents,
  };
}

export interface UpsertInvoiceInput {
  id?: string;
  orgId: string;
  applicationId?: string | null;
  projectId?: string | null;
  amountCents: number;
  issuedAt?: Date | null;
  dueAt?: Date | null;
  reference?: string | null;
  note?: string | null;
}

type InvoiceActor = { actorUserId: string; request?: Request };

export async function upsertInvoice(
  input: UpsertInvoiceInput,
  ctx: InvoiceActor,
  tx?: EventTx,
): Promise<{ id: string }> {
  const data = {
    amountCents: input.amountCents,
    applicationId: input.applicationId ?? null,
    projectId: input.projectId ?? null,
    issuedAt: input.issuedAt ?? null,
    dueAt: input.dueAt ?? null,
    reference: input.reference ?? null,
    note: input.note ?? null,
  };
  return withEventsTx(tx, async (db) => {
    if (input.id) {
      const updated = await db.partnerInvoice.update({
        where: { id: input.id },
        data,
        select: { id: true, orgId: true },
      });
      await emit(db, {
        type: "partner.invoice.updated",
        entityId: updated.id,
        actor: memberActor(ctx.actorUserId),
        data: { orgId: updated.orgId, amountCents: input.amountCents },
        request: ctx.request,
      });
      return { id: updated.id };
    }
    const created = await db.partnerInvoice.create({
      data: { ...data, orgId: input.orgId },
      select: { id: true },
    });
    await emit(db, {
      type: "partner.invoice.created",
      entityId: created.id,
      actor: memberActor(ctx.actorUserId),
      data: { orgId: input.orgId, amountCents: input.amountCents },
      request: ctx.request,
    });
    return { id: created.id };
  });
}

export type SetInvoiceStatusResult = { ok: true } | { error: string };

/** Issued logs InvoiceIssued, Paid logs InvoicePaid on the org timeline (and stamps the matching date if unset). */
export async function setInvoiceStatus(
  args: {
    invoiceId: string;
    status: PartnerInvoiceStatus;
    actorUserId: string;
    request?: Request;
  },
  tx?: EventTx,
): Promise<SetInvoiceStatusResult> {
  const invoice = await prisma.partnerInvoice.findUnique({
    where: { id: args.invoiceId },
    select: { orgId: true, applicationId: true, status: true, issuedAt: true, paidAt: true },
  });
  if (!invoice) return { error: "Invoice not found." };

  const now = new Date();
  const wasIssued = invoice.status === "Issued" || invoice.status === "Paid";
  const wasPaid = invoice.status === "Paid";
  await withEventsTx(tx, async (db) => {
    await db.partnerInvoice.update({
      where: { id: args.invoiceId },
      data: {
        status: args.status,
        ...(args.status === "Issued" && !invoice.issuedAt ? { issuedAt: now } : {}),
        ...(args.status === "Paid" && !invoice.paidAt ? { paidAt: now } : {}),
      },
    });

    if (args.status === "Issued" && !wasIssued) {
      await logPartnerActivity(db, {
        orgId: invoice.orgId,
        applicationId: invoice.applicationId,
        actorUserId: args.actorUserId,
        type: "InvoiceIssued",
        metadata: { invoiceId: args.invoiceId },
      });
    } else if (args.status === "Paid" && !wasPaid) {
      await logPartnerActivity(db, {
        orgId: invoice.orgId,
        applicationId: invoice.applicationId,
        actorUserId: args.actorUserId,
        type: "InvoicePaid",
        metadata: { invoiceId: args.invoiceId },
      });
    }

    if (invoice.status !== args.status) {
      await emit(db, {
        type: "partner.invoice.status.changed",
        entityId: args.invoiceId,
        actor: memberActor(args.actorUserId),
        data: { orgId: invoice.orgId, from: invoice.status, to: args.status },
        request: args.request,
      });
    }
  });

  return { ok: true };
}
