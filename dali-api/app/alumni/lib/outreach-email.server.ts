import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { bodyToHtml, escapeHtml, htmlToPlainText } from "~/lib/email";
import { memberActor, withEvents } from "~/lib/events/emit.server";
import { moveTask } from "~/projects/lib/task-status.server";
import { changeTaskAssignees } from "~/projects/lib/task-assignees.server";
import { addTaskComment } from "~/projects/lib/task-comments.server";
import { enqueueOutbound } from "~/lib/outbound.server";
import { alumniOutreachEmailKey } from "~/lib/outbound-keys.server";
import { interpolateVars } from "~/lib/template-variables";
import { normalizeEmailAddress } from "~/lib/user-email.server";
import { renderFramedEmail } from "~/email/lib/layout.server";
import { emailTemplateDef } from "~/email/lib/registry";
import { previewLine } from "~/email/lib/template-mail";
import { getEmailTemplate } from "~/email/lib/templates.server";
import { alumContactAddress, isDartmouthAddress } from "./alumni-invite-batch.server";

export const OUTREACH_TEMPLATE_KEY = "alumni.outreach" as const;
export const SUBJECT_MAX = 200;
export const BODY_MAX = 10_000;

export class OutreachEmailError extends Error {
  constructor(
    message: string,
    public status: 400 | 404 | 409,
  ) {
    super(message);
    this.name = "OutreachEmailError";
  }
}

const CARD_SELECT = {
  id: true,
  projectId: true,
  status: true,
  alumId: true,
  project: { select: { kind: true } },
  story: { select: { title: true } },
  epic: { select: { title: true } },
  assignees: { select: { userId: true }, take: 1 },
  alum: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      daliEmail: true,
      personalEmail: true,
      alumniOnboardedAt: true,
      alumniInvites: { where: { usedAt: { not: null } }, select: { id: true }, take: 1 },
    },
  },
} as const;

async function loadCard(taskId: string) {
  const card = await prisma.task.findUnique({ where: { id: taskId }, select: CARD_SELECT });
  if (!card || card.project.kind !== "AlumniOutreach" || !card.alum) throw new OutreachEmailError("Card not found", 404);
  const alum = card.alum;
  const address = alumContactAddress({
    email: alum.email,
    daliEmail: alum.daliEmail,
    personalEmail: alum.personalEmail,
    alumniOnboardedAt: alum.alumniOnboardedAt,
    hasUsedInvite: alum.alumniInvites.length > 0,
  });
  return { card, alum, address };
}

function outreachVars(
  card: { epic: { title: string } | null; story: { title: string } | null },
  alum: { firstName: string },
  senderName: string,
): Record<string, string> {
  return { firstName: alum.firstName, initiative: card.epic?.title ?? "", role: card.story?.title ?? "", senderName };
}

export type OutreachComposeDraft = {
  subject: string;
  body: string;
  address: string | null;
  dartmouthOnly: boolean;
  alumName: string;
};

export async function prepareOutreachEmail(
  taskId: string,
  senderName: string,
  opts: { raw?: boolean } = {},
): Promise<OutreachComposeDraft> {
  const { card, alum, address } = await loadCard(taskId);
  const copy = await getEmailTemplate(OUTREACH_TEMPLATE_KEY);
  const vars = outreachVars(card, alum, senderName);
  const fill = (text: string) => (opts.raw ? text : interpolateVars(text, vars));
  return {
    subject: fill(copy?.subject ?? ""),
    body: fill(copy?.body ?? ""),
    address,
    dartmouthOnly: isDartmouthAddress(address),
    alumName: fullName(alum),
  };
}

export async function sendOutreachEmail(args: {
  taskId: string;
  actorId: string;
  composeId: string;
  subject: string;
  body: string;
}): Promise<{ queued: boolean; deduped: boolean; statusMoved: boolean }> {
  if (!args.composeId) throw new OutreachEmailError("Missing compose id", 400);

  const { card, alum, address } = await loadCard(args.taskId);
  const sender = await prisma.user.findUnique({ where: { id: args.actorId }, select: { firstName: true, lastName: true } });
  const vars = outreachVars(card, alum, sender ? fullName(sender) : "");
  const subject = interpolateVars(args.subject.trim(), vars);
  const body = interpolateVars(args.body.trim(), vars);
  if (!subject || subject.length > SUBJECT_MAX) throw new OutreachEmailError("Add a subject", 400);
  if (!body || body.length > BODY_MAX) throw new OutreachEmailError("Add a message", 400);
  if (!address) throw new OutreachEmailError("This alum has no email address on file", 409);

  const bodyHtml = bodyToHtml(escapeHtml(body));
  const mail = renderFramedEmail(
    { subject, preheader: previewLine(bodyHtml, subject), bodyHtml, text: htmlToPlainText(bodyHtml) },
    { footer: emailTemplateDef(OUTREACH_TEMPLATE_KEY).footer, blocksSeed: OUTREACH_TEMPLATE_KEY },
  );
  const { deduped } = await enqueueOutbound({
    channel: "email",
    purpose: emailTemplateDef(OUTREACH_TEMPLATE_KEY).purpose,
    dedupKey: alumniOutreachEmailKey(args.taskId, args.composeId),
    target: normalizeEmailAddress(address),
    recipientUserId: alum.id,
    subject: mail.subject,
    bodyHtml: mail.html,
    bodyText: mail.text,
    eventType: "alumni.outreach.email",
  });
  if (deduped) return { queued: false, deduped: true, statusMoved: false };

  const now = new Date();
  const moveToAsked = card.status === "Todo";
  const assign = card.assignees.length === 0;
  await withEvents(async (tx) => {
    await tx.task.update({ where: { id: args.taskId }, data: { lastContactedAt: now, activityAt: now } });
    if (moveToAsked) {
      await moveTask({ taskId: args.taskId, actorId: args.actorId, status: "InProgress", quiet: true }, tx);
    } else if (assign) {
      await changeTaskAssignees({ taskId: args.taskId, projectId: card.projectId, actor: memberActor(args.actorId), add: [args.actorId], offTeam: "skip" }, tx);
    }
    await addTaskComment({ taskId: args.taskId, authorId: args.actorId, body: `Emailed “${subject}”`, quiet: true }, tx);
  });
  return { queued: true, deduped: false, statusMoved: moveToAsked };
}
