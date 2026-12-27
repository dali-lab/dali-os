import { getFrontendUrl } from "~/lib/app-env";

import { renderFramedEmailAt, type FramedEmailOptions } from "~/email/lib/layout";
import { renderMemberEmailDocument, type MemberEmailArgs } from "~/email/lib/member-email";
import type { AuthEmailParts } from "~/email/lib/auth-email";

export type RenderedEmail = { html: string; text: string };

export function renderMemberEmail(
  args: Omit<MemberEmailArgs, "baseUrl"> & { baseUrl?: string },
): RenderedEmail {
  return renderMemberEmailDocument({ ...args, baseUrl: args.baseUrl ?? getFrontendUrl() });
}

export function renderFramedEmail(
  parts: AuthEmailParts,
  opts?: FramedEmailOptions,
): RenderedEmail & { subject: string } {
  return renderFramedEmailAt(getFrontendUrl(), parts, opts);
}

export function renderAuthEmail(parts: AuthEmailParts): RenderedEmail & { subject: string } {
  return renderFramedEmail(parts, { footer: "transactional", blocksSeed: parts.subject });
}
