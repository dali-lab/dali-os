import { htmlToPlainText } from "~/lib/email";

import { renderForSlot, type TemplateSlot } from "~/hiring/lib/email-variables";

import { renderFramedEmail, renderMemberEmail } from "~/email/lib/layout.server";
import { notificationCopyDef, type NotificationCopyKey } from "~/email/lib/notification-copy";
import { NOTIFY_KEY_PREFIX, emailTemplateDef, hiringKey, type EmailTemplateKey } from "~/email/lib/registry";

export function renderTemplateMail(
  key: EmailTemplateKey,
  rendered: { subject: string; html: string },
  opts?: { text?: string },
): { subject: string; html: string; text: string } {
  if (key.startsWith(NOTIFY_KEY_PREFIX)) {
    const copyKey = key.slice(NOTIFY_KEY_PREFIX.length) as NotificationCopyKey;
    const mail = renderMemberEmail({
      title: rendered.subject,
      bodyHtml: rendered.html,
      blocksSeed: notificationCopyDef(copyKey).eventType,
    });
    return { subject: rendered.subject, ...mail };
  }
  return renderFramedEmail(
    {
      subject: rendered.subject,
      preheader: rendered.subject,
      bodyHtml: rendered.html,
      text: opts?.text ?? htmlToPlainText(rendered.html),
    },
    { footer: emailTemplateDef(key).footer, blocksSeed: key },
  );
}

export function renderSlotMail(
  slot: TemplateSlot,
  template: { subject: string; body: string },
  vars: Parameters<typeof renderForSlot>[2],
): { subject: string; html: string; text: string } {
  return renderTemplateMail(hiringKey(slot), renderForSlot(slot, template, vars));
}
