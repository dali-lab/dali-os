import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { getFrontendUrl, PARTNERS_FROM_EMAIL } from "~/lib/app-env";
import { escapeHtml, htmlToPlainText } from "~/lib/email";
import { renderFramedEmail } from "~/email/lib/layout.server";
import { mutedNote } from "~/email/lib/auth-email";
import { MEMBER_COLORS } from "~/email/lib/member-frame";
import { prisma } from "~/lib/db.server";
import type { EventType } from "~/lib/notification-events";
import { logPartnerActivity } from "./partner-activity.server";
import { notifyPartnerContact } from "./partner-notify.server";

// All partner-facing mail goes through the outbox as the Partners Gmail
// identity (resolved at drain — retry, per-sender cap, and history come with
// it). Recipients can be on any provider; nothing here requires the partner to
// have a Google account.
//
// Every body is composed here and framed by the shared layout. Two things changed
// when that landed, both correctness rather than style:
//
//  * Interpolated values are escaped. Contact names, org names and the free-text
//    blocks an operator types in the triage/reject/learn-more modals were spliced
//    into markup raw, so an ampersand or a stray "<" broke rendering.
//  * Each email carries a plain-text part, derived from its own body.
//
// The operator-typed blocks keep `white-space: pre-wrap` so their line breaks
// survive, which is why they are escaped rather than converted to <p> runs.

export type EmailContext = { applicationId?: string | null; actorUserId?: string | null };

type SendOpts = {
  dedupKey?: string | null;
  eventType?: string;
  mirror?: {
    kind: string;
    ctx?: EmailContext;
    notify?: { eventType: EventType; title: string; body?: string; link: string };
  };
};

async function send(
  to: string,
  parts: { subject: string; bodyHtml: string; preheader: string; cta?: { href: string; label: string } },
  opts: SendOpts = {},
): Promise<void> {
  const bodyText = htmlToPlainText(parts.bodyHtml);
  const mail = await renderFramedEmail({ ...parts, text: bodyText }, { footer: "transactional", blocksSeed: opts.eventType ?? "partner.email" });
  const { id, deduped } = await enqueueOutbound({
    channel: "email",
    purpose: "Partners",
    dedupKey: opts.dedupKey ?? null,
    target: to,
    subject: mail.subject,
    bodyHtml: mail.html,
    bodyText: mail.text,
    eventType: opts.eventType ?? "partner.email",
  });
  await drainNow([id]);
  if (deduped || !opts.mirror) return;

  const { kind, ctx, notify } = opts.mirror;
  try {
    if (ctx?.applicationId) {
      await logPartnerActivity(prisma, {
        applicationId: ctx.applicationId,
        actorUserId: ctx.actorUserId ?? null,
        type: "EmailSent",
        body: bodyText,
        metadata: { kind, subject: parts.subject, partnerVisible: true },
      });
    }
    if (notify) await notifyPartnerContact({ ...notify, contact: { email: to } });
  } catch (err) {
    console.error("partner email mirror failed", kind, err);
  }
}

const appLink = (applicationId?: string | null) =>
  applicationId ? `/partner/applications/${applicationId}` : "/partner";

export type PartnerVisibleEmail = {
  id: string;
  subject: string;
  body: string;
  sentAt: Date;
  fromName: string | null;
};

export async function listPartnerVisibleEmails(applicationId: string): Promise<PartnerVisibleEmail[]> {
  const rows = await prisma.partnerActivity.findMany({
    where: {
      applicationId,
      type: "EmailSent",
      metadata: { path: ["partnerVisible"], equals: true },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      body: true,
      metadata: true,
      createdAt: true,
      actorUserId: true,
    },
  });
  const actorIds = [...new Set(rows.map((r) => r.actorUserId).filter((id): id is string => !!id))];
  const actors = actorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, firstName: true, lastName: true },
      })
    : [];
  const nameById = new Map(actors.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(" ")]));
  return rows.map((r) => {
    const meta = (r.metadata ?? {}) as { subject?: unknown };
    const fromName = (r.actorUserId && nameById.get(r.actorUserId)) || "";
    return {
      id: r.id,
      subject: typeof meta.subject === "string" ? meta.subject : "",
      body: r.body ?? "",
      sentAt: r.createdAt,
      fromName: fromName || null,
    };
  });
}

const greeting = (name: string | null) =>
  `<p style="margin:0 0 16px;">Hi ${name ? escapeHtml(name) : "there"},</p>`;

// An operator-typed block: escaped, but with its line breaks preserved.
const typed = (text: string) =>
  `<p style="margin:0 0 16px;white-space:pre-wrap;">${escapeHtml(text)}</p>`;

const aside = mutedNote;

// Sent after triage when the lab wants more information before deciding, or to
// communicate generic next steps.
export async function sendTriageNextStepsEmail(
  to: string,
  contactName: string | null,
  nextSteps: string,
  ctx?: EmailContext,
): Promise<void> {
  await send(
    to,
    {
      subject: "Next steps on your DALI project inquiry",
      preheader: "Where your project inquiry stands and what happens next.",
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">Thanks for reaching out to the DALI Lab. Here's where things stand and what we'd like to do next:</p>`,
        typed(nextSteps),
        aside("Just reply to this email with any questions."),
      ].join("\n"),
    },
    { eventType: "partner.triage", mirror: { kind: "next-steps", ctx } },
  );
}

// Sent when Core schedules/logs a discovery meeting with the partner.
export async function sendMeetingInviteEmail(
  to: string,
  contactName: string | null,
  when: string,
  details?: string,
  ctx?: EmailContext,
): Promise<void> {
  await send(
    to,
    {
      subject: "Let's meet about your DALI project",
      preheader: `Proposed time: ${when}`,
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">We'd love to meet to learn more about your project. We're proposing:</p>`,
        `<p style="margin:0 0 16px;"><strong>${escapeHtml(when)}</strong></p>`,
        details ? typed(details) : "",
        aside("Reply to confirm or suggest another time."),
      ]
        .filter(Boolean)
        .join("\n"),
    },
    { eventType: "partner.meeting_invite", mirror: { kind: "meeting-invite", ctx } },
  );
}

// Sent on an accept/promote decision.
export async function sendDecisionAcceptedEmail(
  to: string,
  contactName: string | null,
  projectName?: string,
  ctx?: EmailContext,
): Promise<void> {
  await send(
    to,
    {
      subject: "Good news from the DALI Lab",
      preheader: "We're moving forward with your project.",
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">We're excited to move forward with your project${
          projectName ? `, <strong>${escapeHtml(projectName)}</strong>` : ""
        }. Our team will be in touch shortly with next steps, including scope, timeline, and a Statement of Work.</p>`,
        aside("We're looking forward to working together."),
      ].join("\n"),
    },
    {
      eventType: "partner.decision.accepted",
      mirror: {
        kind: "accepted",
        ctx,
        notify: {
          eventType: "partner.decision",
          title: "Good news about your project",
          body: "The DALI team is moving forward with your project. Check your email for next steps.",
          link: appLink(ctx?.applicationId),
        },
      },
    },
  );
}

// Sent on a reject decision. `reason` is optional partner-facing context.
export async function sendDecisionRejectedEmail(
  to: string,
  contactName: string | null,
  reason?: string,
  ctx?: EmailContext,
): Promise<void> {
  await send(
    to,
    {
      subject: "An update on your DALI project inquiry",
      preheader: "An update on the project you shared with us.",
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">Thank you for considering the DALI Lab and for taking the time to share your project with us. After careful review, we've decided not to move forward at this time.</p>`,
        reason ? typed(reason) : "",
        `<p style="margin:0;">We'd genuinely welcome hearing from you again in the future.</p>`,
      ]
        .filter(Boolean)
        .join("\n"),
    },
    {
      eventType: "partner.decision.rejected",
      mirror: {
        kind: "rejected",
        ctx,
        notify: {
          eventType: "partner.decision",
          title: "An update on your project inquiry",
          body: "The DALI team sent you an update. Check your email for details.",
          link: appLink(ctx?.applicationId),
        },
      },
    },
  );
}

// Sent when the lab needs more information before it can decide ("learn more").
export async function sendLearnMoreRequestEmail(
  to: string,
  contactName: string | null,
  whatWeNeed: string,
  ctx?: EmailContext,
): Promise<void> {
  await send(
    to,
    {
      subject: "A few questions about your DALI project",
      preheader: "A few questions before we decide on next steps.",
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">We're interested in your project and would like to learn a bit more before we decide on next steps. Could you help us with the following?</p>`,
        typed(whatWeNeed),
        aside("Just reply to this email, and thank you."),
      ].join("\n"),
    },
    {
      eventType: "partner.learn_more",
      mirror: {
        kind: "learn-more",
        ctx,
        notify: {
          eventType: "partner.more_info_requested",
          title: "The DALI team has questions about your project",
          body: "Check your email for what the team needs to move forward.",
          link: appLink(ctx?.applicationId),
        },
      },
    },
  );
}

// Sent when a partner submits the project-inquiry form.
//
// NEW outbound mail, not a restyling of something existing: submitting the form
// used to notify the form's creator and tell the applicant nothing, so a partner
// got silence until someone triaged them. Keyed on the application so a double
// submit can't double-confirm.
export async function sendApplicationReceivedEmail(
  to: string,
  contactName: string | null,
  applicationId: string,
): Promise<void> {
  await send(
    to,
    {
      subject: "We got your DALI project inquiry",
      preheader: "Your project inquiry reached the DALI Lab.",
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">Thanks for telling us about your project. Your inquiry is in front of the DALI Lab team now.</p>`,
        `<p style="margin:0 0 16px;">We review inquiries as they come in and will be in touch with next steps. If we need anything else to understand the project, we'll ask.</p>`,
        aside("You can reply to this email with anything you'd like to add."),
      ].join("\n"),
    },
    {
      dedupKey: `partner.application.received:${applicationId}`,
      eventType: "partner.application_received",
      mirror: { kind: "application-received", ctx: { applicationId } },
    },
  );
}

// Sent when Core declines a partner's self-service meeting request (the real
// scheduler grid on the portal).
export async function sendMeetingRequestDeclinedEmail(
  to: string,
  contactName: string | null,
  note?: string | null,
  ctx?: EmailContext,
): Promise<void> {
  const portalUrl = `${getFrontendUrl()}/partner`;
  await send(
    to,
    {
      subject: "About your meeting request",
      preheader: "The DALI team can't make that time work.",
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">We're not able to meet at the time you requested.</p>`,
        note ? typed(note) : "",
        `<p style="margin:0;"><a href="${escapeHtml(portalUrl)}">Request another time</a> whenever works for you.</p>`,
      ]
        .filter(Boolean)
        .join("\n"),
    },
    {
      eventType: "partner.meeting_request_declined",
      mirror: {
        kind: "meeting-request-declined",
        ctx,
        notify: {
          eventType: "partner.meeting_request_declined",
          title: "About your meeting request",
          body: "The DALI team can't make that time. You can request another time.",
          link: appLink(ctx?.applicationId),
        },
      },
    },
  );
}

// Sent when Core sends a partner their contract to sign.
export async function sendContractSentEmail(
  to: string,
  contactName: string | null,
  signUrl: string,
  ctx?: EmailContext,
): Promise<void> {
  await send(
    to,
    {
      subject: "Your DALI contract is ready to sign",
      preheader: "Review and sign your contract to move forward.",
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">Your contract is ready. Please review and sign it at your convenience:</p>`,
        `<p style="margin:0 0 16px;"><a href="${escapeHtml(signUrl)}">Review and sign the contract</a></p>`,
        aside("Reply to this email with any questions."),
      ].join("\n"),
    },
    {
      eventType: "partner.contract_sent",
      mirror: {
        kind: "contract-sent",
        ctx,
        notify: {
          eventType: "partner.contract_sent",
          title: "Your contract is ready to sign",
          body: "Review and sign it from your application.",
          link: appLink(ctx?.applicationId),
        },
      },
    },
  );
}

export async function sendContractWithdrawnEmail(
  to: string,
  contactName: string | null,
  ctx?: EmailContext,
): Promise<void> {
  await send(
    to,
    {
      subject: "Your DALI contract was withdrawn",
      preheader: "You don't need to sign it.",
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">We withdrew the contract we sent you, so you don't need to sign it. If there's a corrected version, we'll send it to you.</p>`,
        aside("Reply to this email with any questions."),
      ].join("\n"),
    },
    {
      eventType: "partner.contract_withdrawn",
      mirror: {
        kind: "contract-withdrawn",
        ctx,
        notify: {
          eventType: "partner.contract_withdrawn",
          title: "Your contract was withdrawn",
          body: "You don't need to sign it. If there's a corrected version, we'll send it to you.",
          link: appLink(ctx?.applicationId),
        },
      },
    },
  );
}

// Sent when Core shares the statement of work for the partner to review.
export async function sendSowSharedEmail(
  to: string,
  contactName: string | null,
  applicationId: string,
  actorUserId?: string | null,
): Promise<void> {
  const sowUrl = `${getFrontendUrl()}/partner/applications/${applicationId}`;
  await send(
    to,
    {
      subject: "Your statement of work is ready to review",
      preheader: "Review the statement of work for your DALI project.",
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">The statement of work for your project is ready for you to review:</p>`,
        `<p style="margin:0 0 16px;"><a href="${escapeHtml(sowUrl)}">Review the statement of work</a></p>`,
        aside("Once it looks right, you can accept it from that page."),
      ].join("\n"),
    },
    {
      eventType: "partner.sow_shared",
      mirror: {
        kind: "sow-shared",
        ctx: { applicationId, actorUserId },
        notify: {
          eventType: "partner.sow_shared",
          title: "Your statement of work is ready to review",
          body: "Review it from your application and approve it when it looks right.",
          link: appLink(applicationId),
        },
      },
    },
  );
}

export async function sendMemberEmailConflictEmail(to: string): Promise<void> {
  const loginUrl = `${getFrontendUrl()}/login`;
  await send(
    to,
    {
      subject: "This email belongs to a DALI account",
      preheader: "Sign in at the regular DALI OS page instead.",
      bodyHtml: [
        `<p style="margin:0 0 16px;">A partner-portal sign-in was requested for this address, but it's associated with an existing DALI account.</p>`,
        `<p style="margin:0 0 16px;">If that was you: lab members and Dartmouth students sign in at the regular <a href="${escapeHtml(loginUrl)}">DALI OS sign-in page</a>. To create a separate partner account, use a different work email address.</p>`,
        aside("If you didn't request this, you can ignore this email."),
      ].join("\n"),
    },
    { eventType: "partner.member_conflict" },
  );
}

// Sent once by the partner-survey-send job when a ProjectPartner's endedAt
// is set, inviting the org's contact to fill the bound post-project survey.
export async function sendPartnerSurveyEmail(
  to: string,
  contactName: string | null,
  projectName: string,
  surveyUrl: string,
  projectPartnerId: string,
  ctx?: EmailContext,
): Promise<void> {
  await send(
    to,
    {
      subject: "How did your DALI project go?",
      preheader: "A few questions now that your project has wrapped.",
      bodyHtml: [
        greeting(contactName),
        `<p style="margin:0 0 16px;">Your project${
          projectName ? `, <strong>${escapeHtml(projectName)}</strong>,` : ""
        } has wrapped up with the DALI Lab. We'd love to hear how it went.</p>`,
        aside(`<a href="${escapeHtml(surveyUrl)}">Share your feedback</a>. It only takes a few minutes.`),
      ].join("\n"),
    },
    {
      dedupKey: `partner.survey.invite:${projectPartnerId}`,
      eventType: "partner.survey_invite",
      mirror: {
        kind: "survey-invite",
        ctx,
        notify: {
          eventType: "partner.survey_invite",
          title: "How did your project go?",
          body: "Share feedback now that your project has wrapped up.",
          link: `/partner/survey/${projectPartnerId}`,
        },
      },
    },
  );
}

export type WebsiteMeetingRequest = {
  name: string;
  email: string;
  org: string;
  project: string;
  need: string;
  plan: string;
  payer: string;
  wantsMeeting: boolean;
  billing?: string | null;
  addons?: string[] | null;
  notes?: string | null;
};

// Sent to the lab's own partners@ inbox, not to the partner, for every request
// from the website's support plan finder. Requests that ask to meet are marked
// in the subject. No dedup key: each request is its own ask.
export async function sendWebsiteMeetingRequestEmail(req: WebsiteMeetingRequest): Promise<void> {
  const row = (label: string, value: string) =>
    `<tr><td style="padding:4px 16px 4px 0;color:${MEMBER_COLORS.muted};vertical-align:top;white-space:nowrap;">${label}</td><td style="padding:4px 0;">${value}</td></tr>`;
  const mailto = `mailto:${encodeURIComponent(req.email)}`;
  const who = `<strong>${escapeHtml(req.name)}</strong> from ${escapeHtml(req.org)}`;
  const project = `<strong>${escapeHtml(req.project)}</strong>`;
  await send(
    PARTNERS_FROM_EMAIL,
    {
      subject: `${req.wantsMeeting ? "Meeting request" : "Support request"}: ${req.name} (${req.org})`,
      preheader: req.wantsMeeting
        ? `${escapeHtml(req.name)} would like to talk about support for ${escapeHtml(req.project)}.`
        : `${escapeHtml(req.name)} asked for ${escapeHtml(req.plan)} for ${escapeHtml(req.project)}.`,
      bodyHtml: [
        req.wantsMeeting
          ? `<p style="margin:0 0 16px;">${who} asked to meet about support for ${project} on the website's support plan finder.</p>`
          : `<p style="margin:0 0 16px;">${who} sent a support request for ${project} on the website's support plan finder. They don't need a call.</p>`,
        `<table role="presentation" style="border-collapse:collapse;margin:0 0 16px;font-size:14px;">`,
        row("Email", `<a href="${escapeHtml(mailto)}">${escapeHtml(req.email)}</a>`),
        row("Organization", escapeHtml(req.org)),
        row("Project", escapeHtml(req.project)),
        row("Needs", escapeHtml(req.need)),
        row("Plan", escapeHtml(req.plan)),
        req.billing ? row("Billing", escapeHtml(req.billing)) : "",
        req.addons?.length ? row("Add-ons", req.addons.map(escapeHtml).join(", ")) : "",
        row("Paying as", escapeHtml(req.payer)),
        row("Wants to meet", req.wantsMeeting ? "Yes" : "No"),
        `</table>`,
        req.notes ? typed(req.notes) : "",
        aside(
          req.wantsMeeting
            ? "We told them we'd get back to them soon. Reply to set up a time."
            : "We told them we'd get back to them soon to confirm their plan and billing.",
        ),
      ].join("\n"),
      cta: { href: mailto, label: `Reply to ${escapeHtml(req.name)}` },
    },
    { eventType: req.wantsMeeting ? "partner.website_meeting_request" : "partner.website_support_request" },
  );
}
