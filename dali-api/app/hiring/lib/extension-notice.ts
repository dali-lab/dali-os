import { renderSlotMail } from "~/hiring/lib/slot-mail.server";
import { prisma } from "~/lib/db.server";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { getApplicationsGmailRefreshToken } from "~/lib/gmail-integration.server";
import { APPLICATION_TZ, APPLICATION_TZ_LABEL } from "~/lib/timezone";
import { notificationSlot } from "./email-variables";
import { getHiringEmail } from "~/hiring/lib/hiring-emails.server";
import { logAuditEvent } from "~/lib/audit";

function formatCloseInstant(d: Date): string {
  return `${d.toLocaleString("en-US", {
    timeZone: APPLICATION_TZ,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })} ${APPLICATION_TZ_LABEL}`;
}

interface DraftRecipient {
  applicationId: string;
  email: string;
  firstName: string;
}

// Recipients are applicants in this cycle who:
//   - have an Application row (one per applicant per cycle, by unique constraint)
//   - have at least one DomainApplication selected (i.e. they meaningfully
//     engaged beyond just clicking "Start Application")
//   - have no Submitted or Withdrawn status update (i.e. still a draft)
//
// One Application per applicant means one email per applicant regardless
// of how many DomainApplications they have.
async function getDraftRecipients(cycleId: string): Promise<DraftRecipient[]> {
  const applications = await prisma.application.findMany({
    where: {
      applicationCycleId: cycleId,
      // Skip applicants who never picked a domain — clicked Start, didn't
      // engage. They aren't really "drafts" in any meaningful sense.
      domainApplications: { some: { selected: true } },
      // Exclude any application that has *ever* been Submitted or Withdrawn
      // (not just whose latest status is Submitted/Withdrawn). Defensive
      // against future state machines that might re-enter Draft.
      statusUpdates: {
        none: { newStatus: { in: ["Submitted", "Withdrawn"] } },
      },
    },
    include: {
      user: { select: { firstName: true, dartmouthEmail: true, netId: true } },
    },
  });
  const out: DraftRecipient[] = [];
  for (const app of applications) {
    const email = app.user.dartmouthEmail ?? (app.user.netId ? `${app.user.netId}@dartmouth.edu` : null);
    if (!email) continue;
    out.push({ applicationId: app.id, email, firstName: app.user.firstName });
  }
  return out;
}

interface SendResult {
  attempted: number;
  succeeded: number;
  failed: number;
  alreadySent: number;
}

interface BlastContext {
  cycleId: string;
  refreshToken: string;
  binding: { subject: string; body: string };
  originalCloseDate: Date;
  closeDate: Date;
  drain: boolean;
}

async function blastExtensionNotice(ctx: BlastContext): Promise<SendResult> {
  const recipients = await getDraftRecipients(ctx.cycleId);

  const originalCloseDate = formatCloseInstant(ctx.originalCloseDate);
  const newCloseDate = formatCloseInstant(ctx.closeDate);

  let succeeded = 0;
  let failed = 0;
  let alreadySent = 0;
  const ids: Array<string | null> = [];
  for (const r of recipients) {
    try {
      const { subject, html, text } = renderSlotMail(
        notificationSlot("ApplicationExtensionNotice"),
        ctx.binding,
        { firstName: r.firstName, originalCloseDate, newCloseDate },
      );
      const enq = await enqueueOutbound({
        channel: "email",
        purpose: "Hiring",
        dedupKey: `hiring.extension:${ctx.cycleId}:${r.applicationId}`,
        target: r.email,
        subject,
        bodyHtml: html,
        bodyText: text,
        eventType: "hiring.extension_notice",
      });
      if (enq.deduped) {
        alreadySent++;
      } else {
        ids.push(enq.id);
        succeeded++;
      }
    } catch (err) {
      failed++;
      console.error(`Failed to send extension notice to ${r.email}:`, err);
    }
  }
  if (ctx.drain) await drainNow(ids);
  return { attempted: recipients.length, succeeded, failed, alreadySent };
}

async function loadExtensionContext(cycleId: string): Promise<{
  originalCloseDate: Date;
  closeDate: Date;
  extensionNoticeSentAt: Date | null;
} | null> {
  const cycle = await prisma.applicationCycle.findUnique({
    where: { id: cycleId },
    select: {
      originalCloseDate: true,
      closeDate: true,
      extensionNoticeSentAt: true,
    },
  });
  if (!cycle) return null;
  if (!cycle.originalCloseDate || !cycle.closeDate) return null;
  if (cycle.closeDate.getTime() <= cycle.originalCloseDate.getTime()) return null;
  return {
    originalCloseDate: cycle.originalCloseDate,
    closeDate: cycle.closeDate,
    extensionNoticeSentAt: cycle.extensionNoticeSentAt,
  };
}

async function preflight(cycleId: string): Promise<
  | { ok: true; refreshToken: string; binding: { subject: string; body: string } }
  | { ok: false; missing: "gmail" | "template" }
> {
  const refreshToken = await getApplicationsGmailRefreshToken();
  if (!refreshToken) return { ok: false, missing: "gmail" };
  const binding = await getHiringEmail(notificationSlot("ApplicationExtensionNotice"));
  if (!binding) return { ok: false, missing: "template" };
  return { ok: true, refreshToken, binding };
}

export type ExtensionNoticeOutcome =
  | { outcome: "not_due" }
  | { outcome: "preflight_skipped"; missing: "gmail" | "template" }
  | ({ outcome: "sent" } & SendResult);

export async function sendExtensionNoticeIfDue(cycleId: string): Promise<ExtensionNoticeOutcome> {
  try {
    const ctx = await loadExtensionContext(cycleId);
    if (!ctx || ctx.extensionNoticeSentAt) return { outcome: "not_due" };
    const now = Date.now();
    if (now <= ctx.originalCloseDate.getTime() || now >= ctx.closeDate.getTime()) {
      return { outcome: "not_due" };
    }

    const pf = await preflight(cycleId);
    if (!pf.ok) return { outcome: "preflight_skipped", missing: pf.missing };

    const result = await blastExtensionNotice({
      cycleId,
      refreshToken: pf.refreshToken,
      binding: pf.binding,
      originalCloseDate: ctx.originalCloseDate,
      closeDate: ctx.closeDate,
      drain: false,
    });
    if (result.failed === 0) {
      await prisma.applicationCycle.updateMany({
        where: { id: cycleId, extensionNoticeSentAt: null },
        data: { extensionNoticeSentAt: new Date() },
      });
    }
    await logAuditEvent({
      action: "email.extension_notice",
      targetId: cycleId,
      metadata: { mode: "auto", ...result },
    });
    return { outcome: "sent", ...result };
  } catch (err) {
    await logAuditEvent({
      action: "email.extension_notice",
      targetId: cycleId,
      metadata: {
        mode: "auto",
        outcome: "error",
        error: err instanceof Error ? err.message : String(err),
      },
    });
    throw err;
  }
}

export async function resendExtensionNotice(cycleId: string): Promise<SendResult & { outcome: "ok" | "no_extension" | "preflight_skipped" }> {
  const ctx = await loadExtensionContext(cycleId);
  if (!ctx) {
    await logAuditEvent({
      action: "email.extension_notice",
      targetId: cycleId,
      metadata: { mode: "manual", outcome: "no_extension" },
    });
    return { attempted: 0, succeeded: 0, failed: 0, alreadySent: 0, outcome: "no_extension" };
  }
  const pf = await preflight(cycleId);
  if (!pf.ok) {
    await logAuditEvent({
      action: "email.extension_notice",
      targetId: cycleId,
      metadata: { mode: "manual", outcome: "preflight_skipped" },
    });
    return { attempted: 0, succeeded: 0, failed: 0, alreadySent: 0, outcome: "preflight_skipped" };
  }
  await prisma.applicationCycle.update({
    where: { id: cycleId },
    data: { extensionNoticeSentAt: new Date() },
  });
  const result = await blastExtensionNotice({
    cycleId,
    refreshToken: pf.refreshToken,
    binding: pf.binding,
    originalCloseDate: ctx.originalCloseDate,
    closeDate: ctx.closeDate,
    drain: true,
  });
  await logAuditEvent({
    action: "email.extension_notice",
    targetId: cycleId,
    metadata: { mode: "manual", ...result },
  });
  return { ...result, outcome: "ok" };
}
