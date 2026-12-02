import { getFrontendUrl } from "~/lib/app-env";

import type { EmailTemplateKey } from "~/email/lib/registry";
import { renderTemplateMailAt } from "~/email/lib/template-mail";

export function renderTemplateMail(
  key: EmailTemplateKey,
  rendered: { subject: string; html: string },
): { subject: string; html: string; text: string } {
  return renderTemplateMailAt(getFrontendUrl(), key, rendered);
}
