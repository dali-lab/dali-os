import { prisma } from "~/lib/db.server";
import { listShowOnProjectsMilestones } from "~/core/lib/milestones.server";
import { partnerApplicationsWhere } from "./partner-access";
import { partnerContractStatus } from "./partner-contract.server";
import { CONTRACT_SIGNER_SELECT, pickContractSigner } from "./partner-contract";
import { sowApprovalStatus } from "./partner-finance.server";
import type { PartnerStage } from "./partner-application";
import {
  currentCardTerm,
  endedLine,
  formatDay,
  milestoneLine,
  nextMilestone,
  sowAgreementLabel,
  termWeekLabel,
  type CardTerm,
  type WaitingItem,
} from "./partner-home";

type Viewer = { contactId: string; orgIds: string[] };

export type HomeApplication = {
  id: string;
  title: string;
  iconEmoji: string | null;
  stage: PartnerStage;
  sowState: "Draft" | "Shared" | "Accepted";
  createdAt: string;
  resultingProjectId: string | null;
  submittedBy: string;
  termCodes: string[];
  nextMeetingAt: string | null;
  isApplicant: boolean;
  isSigner: boolean;
  signerName: string | null;
  hasContract: boolean;
};

export async function listVisibleApplications(viewer: Viewer, now = new Date()): Promise<HomeApplication[]> {
  const rows = await prisma.partnerApplication.findMany({
    where: partnerApplicationsWhere(viewer.contactId, viewer.orgIds),
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      iconEmoji: true,
      stage: true,
      sowState: true,
      createdAt: true,
      resultingProjectId: true,
      contractBindingId: true,
      ...CONTRACT_SIGNER_SELECT,
      targetTerms: { select: { term: { select: { code: true, sortKey: true } } } },
      meetings: {
        where: {
          scheduledAt: { gte: now },
          OR: [{ scheduledMeetingId: null }, { scheduledMeeting: { status: { not: "Cancelled" } } }],
        },
        orderBy: { scheduledAt: "asc" },
        take: 1,
        select: { scheduledAt: true },
      },
    },
  });
  return rows.map((r) => {
    const signer = pickContractSigner(r);
    return {
      id: r.id,
      title: r.title,
      iconEmoji: r.iconEmoji,
      stage: r.stage as PartnerStage,
      sowState: r.sowState,
      createdAt: r.createdAt.toISOString(),
      resultingProjectId: r.resultingProjectId,
      submittedBy: r.applicantContact.name,
      termCodes: [...r.targetTerms].sort((a, b) => a.term.sortKey - b.term.sortKey).map((t) => t.term.code),
      nextMeetingAt: r.meetings[0]?.scheduledAt.toISOString() ?? null,
      isApplicant: r.applicantContact.id === viewer.contactId,
      isSigner: signer?.contactId === viewer.contactId,
      signerName: signer?.name ?? null,
      hasContract: r.contractBindingId !== null,
    };
  });
}

export type HomeProjectCard = {
  id: string;
  name: string;
  iconEmoji: string | null;
  ended: boolean;
  contextLine: string | null;
  nextLine: string | null;
};

export type HomeProjects = { cards: HomeProjectCard[]; waiting: WaitingItem[] };

async function milestonesForTerm(
  cache: Map<string, Promise<Awaited<ReturnType<typeof listShowOnProjectsMilestones>>>>,
  termId: string,
  projectId: string,
) {
  const key = `${termId}:${projectId}`;
  let p = cache.get(key);
  if (!p) {
    p = listShowOnProjectsMilestones(termId, projectId);
    cache.set(key, p);
  }
  return p;
}

export async function loadHomeProjects(orgIds: string[], now = new Date()): Promise<HomeProjects> {
  if (orgIds.length === 0) return { cards: [], waiting: [] };
  const rows = await prisma.project.findMany({
    where: {
      partners: { some: { partnerOrgId: { in: orgIds } } },
      status: { not: "Archived" },
    },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      iconEmoji: true,
      partners: {
        where: { partnerOrgId: { in: orgIds } },
        select: { id: true, endedAt: true, surveySentAt: true, surveySubmissionId: true },
      },
      projectTerms: {
        select: { term: { select: { id: true, code: true, sortKey: true, startDate: true, endDate: true } } },
      },
    },
  });

  const cache = new Map<string, Promise<Awaited<ReturnType<typeof listShowOnProjectsMilestones>>>>();
  const waiting: WaitingItem[] = [];
  const cards: HomeProjectCard[] = [];

  for (const p of rows) {
    const terms = p.projectTerms.map((t) => t.term).sort((a, b) => a.sortKey - b.sortKey);
    const cardTerms: (CardTerm & { id: string })[] = terms.map((t) => ({
      id: t.id,
      code: t.code,
      startMs: t.startDate.getTime(),
      endMs: t.endDate.getTime(),
    }));
    const endedDates = p.partners.map((pp) => pp.endedAt);
    const ended = endedDates.length > 0 && endedDates.every((d) => d !== null && d <= now);

    for (const pp of p.partners) {
      if (pp.surveySentAt && !pp.surveySubmissionId) {
        waiting.push({
          key: `survey-${pp.id}`,
          kind: "survey",
          title: `Survey for ${p.name}`,
          detail: "A short survey about the project is waiting.",
          href: `/partner/survey/${pp.id}`,
          actionLabel: "Open survey",
        });
      }
    }

    if (ended) {
      const endedAt = endedDates.reduce<Date>((latest, d) => (d && d > latest ? d : latest), new Date(0));
      cards.push({
        id: p.id,
        name: p.name,
        iconEmoji: p.iconEmoji,
        ended: true,
        contextLine: endedLine({ termCodes: terms.map((t) => t.code), endedAt }),
        nextLine: "Final build and handoff notes are in the project's Drive.",
      });
      continue;
    }

    const term = currentCardTerm(cardTerms, now);
    let nextLine: string | null = null;
    if (term) {
      const milestones = await milestonesForTerm(cache, term.id, p.id);
      nextLine = milestoneLine(nextMilestone(milestones.map((m) => ({ ...m, endsOn: m.endsOn.getTime(), startsOn: m.startsOn.getTime() })), now), now);
    }
    cards.push({
      id: p.id,
      name: p.name,
      iconEmoji: p.iconEmoji,
      ended: false,
      contextLine: term ? termWeekLabel(term, now) : null,
      nextLine,
    });
  }

  return { cards, waiting };
}

export async function waitingOnApplications(applications: HomeApplication[]): Promise<WaitingItem[]> {
  const items: WaitingItem[] = [];
  for (const a of applications) {
    if (a.isApplicant && a.sowState === "Shared") {
      items.push({
        key: `sow-${a.id}`,
        kind: "sow",
        title: `Statement of work for ${a.title}`,
        detail: "The DALI team shared a draft for review and approval.",
        href: `/partner/applications/${a.id}`,
        actionLabel: "Review",
      });
    } else if (a.isApplicant && a.sowState === "Accepted") {
      const status = await sowApprovalStatus(a.id);
      if (status.editedSinceApproval) {
        items.push({
          key: `sow-${a.id}`,
          kind: "sow",
          title: `Statement of work for ${a.title}`,
          detail: "Statement of work changed since approval. It needs approval again.",
          href: `/partner/applications/${a.id}`,
          actionLabel: "Review",
        });
      }
    }
    if (a.hasContract && a.isSigner) {
      const contract = await partnerContractStatus(a.id);
      if (contract.state === "Sent") {
        items.push({
          key: `contract-${a.id}`,
          kind: "contract",
          title: `Contract for ${a.title}`,
          detail: "The contract is ready for a signature.",
          href: `/partner/applications/${a.id}/sign-contract`,
          actionLabel: "Sign",
        });
      }
    }
  }
  return items;
}

export async function loadPartnerHome(viewer: Viewer, now = new Date()) {
  const [applications, projects] = await Promise.all([
    listVisibleApplications(viewer, now),
    loadHomeProjects(viewer.orgIds, now),
  ]);
  const applicationItems = await waitingOnApplications(applications);
  return {
    applications,
    projects: projects.cards,
    waiting: [...applicationItems, ...projects.waiting],
  };
}

export type InvoiceRow = {
  id: string;
  reference: string | null;
  projectName: string | null;
  note: string | null;
  amountCents: number;
  status: "Issued" | "Paid";
  issuedAt: string | null;
  dueAt: string | null;
  paidAt: string | null;
};

export async function listPartnerInvoices(orgIds: string[]): Promise<InvoiceRow[]> {
  if (orgIds.length === 0) return [];
  const rows = await prisma.partnerInvoice.findMany({
    where: { orgId: { in: orgIds }, status: { in: ["Issued", "Paid"] } },
    orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      reference: true,
      projectId: true,
      note: true,
      amountCents: true,
      status: true,
      issuedAt: true,
      dueAt: true,
      paidAt: true,
    },
  });
  const projectIds = [...new Set(rows.map((r) => r.projectId).filter((x): x is string => !!x))];
  const projects = projectIds.length
    ? await prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true } })
    : [];
  const names = new Map(projects.map((p) => [p.id, p.name]));
  return rows.map((r) => ({
    id: r.id,
    reference: r.reference,
    projectName: r.projectId ? (names.get(r.projectId) ?? null) : null,
    note: r.note,
    amountCents: r.amountCents,
    status: r.status as "Issued" | "Paid",
    issuedAt: r.issuedAt?.toISOString() ?? null,
    dueAt: r.dueAt?.toISOString() ?? null,
    paidAt: r.paidAt?.toISOString() ?? null,
  }));
}

export type AgreementRow = {
  key: string;
  kind: "sow" | "contract";
  applicationId: string;
  title: string;
  iconEmoji: string | null;
  statusLabel: string;
  tone: "action" | "done";
  href: string | null;
  linkLabel: string | null;
  pdfUrl: string | null;
};

export async function listPartnerAgreements(applications: HomeApplication[]): Promise<AgreementRow[]> {
  const rows: AgreementRow[] = [];
  const signed: { index: number; bindingId: string }[] = [];
  for (const a of applications) {
    if (a.sowState !== "Draft") {
      const edited = a.sowState === "Accepted" ? (await sowApprovalStatus(a.id)).editedSinceApproval : false;
      const needsApproval = a.sowState === "Shared" || edited;
      const label =
        needsApproval && !a.isApplicant
          ? `Waiting for ${a.submittedBy} to approve`
          : (sowAgreementLabel(a.sowState, edited) ?? "");
      rows.push({
        key: `sow-${a.id}`,
        kind: "sow",
        applicationId: a.id,
        title: `Statement of work · ${a.title}`,
        iconEmoji: a.iconEmoji,
        statusLabel: label,
        tone: a.sowState === "Accepted" && !edited ? "done" : "action",
        href: `/partner/applications/${a.id}`,
        linkLabel: "Open",
        pdfUrl: null,
      });
    }
    if (a.hasContract) {
      const c = await partnerContractStatus(a.id);
      if (c.state === "Sent") {
        rows.push({
          key: `contract-${a.id}`,
          kind: "contract",
          applicationId: a.id,
          title: `Contract · ${a.title}`,
          iconEmoji: a.iconEmoji,
          statusLabel: a.isSigner ? "Ready to sign" : `Waiting for ${a.signerName ?? a.submittedBy} to sign`,
          tone: "action",
          href: a.isSigner ? `/partner/applications/${a.id}/sign-contract` : null,
          linkLabel: a.isSigner ? "Sign" : null,
          pdfUrl: null,
        });
      } else if (c.state === "Signed" && c.bindingId) {
        signed.push({ index: rows.length, bindingId: c.bindingId });
        rows.push({
          key: `contract-${a.id}`,
          kind: "contract",
          applicationId: a.id,
          title: `Contract · ${a.title}`,
          iconEmoji: a.iconEmoji,
          statusLabel: c.signedAt ? `Signed on ${formatDay(c.signedAt)}` : "Signed",
          tone: "done",
          href: null,
          linkLabel: null,
          pdfUrl: c.pdfUrl ?? null,
        });
      }
    }
  }
  if (signed.length > 0) {
    const sigs = await prisma.signingSignature.findMany({
      where: { bindingId: { in: signed.map((s) => s.bindingId) }, roleKey: "member" },
      select: { bindingId: true, typedName: true, signedAt: true },
    });
    for (const s of signed) {
      const sig = sigs.find((x) => x.bindingId === s.bindingId);
      if (sig) rows[s.index]!.statusLabel = `Signed by ${sig.typedName} on ${formatDay(sig.signedAt.toISOString())}`;
    }
  }
  return rows;
}

export async function loadPartnerDocuments(viewer: Viewer) {
  const [applications, invoices] = await Promise.all([
    listVisibleApplications(viewer),
    listPartnerInvoices(viewer.orgIds),
  ]);
  const agreements = await listPartnerAgreements(applications);
  const dueCents = invoices.filter((i) => i.status === "Issued").reduce((sum, i) => sum + i.amountCents, 0);
  return { invoices, agreements, dueCents };
}
