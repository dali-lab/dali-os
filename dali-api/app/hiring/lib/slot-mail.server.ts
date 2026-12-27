import { renderTemplateMail } from "~/email/lib/template-mail.server";
import { hiringKey } from "~/email/lib/registry";
import { renderForSlot, type TemplateSlot } from "~/hiring/lib/email-variables";

export function renderSlotMail(
  slot: TemplateSlot,
  template: { subject: string; body: string },
  vars: Parameters<typeof renderForSlot>[2],
): { subject: string; html: string; text: string } {
  return renderTemplateMail(hiringKey(slot), renderForSlot(slot, template, vars));
}
