import { getFrontendUrl } from "~/lib/app-env";

import { renderEmailDocument } from "~/email/lib/layout";
import { renderMemberEmailDocument, type MemberEmailArgs } from "~/email/lib/member-email";
import { DEFAULT_SETTINGS_PATH, footerText } from "~/email/lib/member-frame";
import type { AuthEmailParts } from "~/email/lib/auth-email";

export type RenderedEmail = { html: string; text: string };

export function renderMemberEmail(
  args: Omit<MemberEmailArgs, "baseUrl"> & { baseUrl?: string },
): RenderedEmail {
  return renderMemberEmailDocument({ ...args, baseUrl: args.baseUrl ?? getFrontendUrl() });
}

export function renderFramedEmail(
  parts: AuthEmailParts,
  opts?: { footer?: "notifications" | "transactional" | "none"; blocksSeed?: string; headline?: string },
): RenderedEmail & { subject: string } {
  const footer = opts?.footer ?? "transactional";
  const baseUrl = getFrontendUrl();
  const html = renderEmailDocument({
    bodyHtml: parts.bodyHtml,
    preheader: parts.preheader,
    cta: parts.cta ?? null,
    footer,
    baseUrl,
    headline: opts?.headline ?? parts.headline,
    blocksSeed: opts?.blocksSeed,
  });
  const settingsUrl = footer === "notifications" ? `${baseUrl.replace(/\/$/, "")}${DEFAULT_SETTINGS_PATH}` : null;
  return { subject: parts.subject, html, text: `${parts.text}\n\n${footerText(settingsUrl)}` };
}

export function renderAuthEmail(parts: AuthEmailParts): RenderedEmail & { subject: string } {
  return renderFramedEmail(parts, { footer: "transactional", blocksSeed: parts.subject });
}
