import { escapeAttr } from "~/email/lib/escape";
import { DEFAULT_SETTINGS_PATH, footerText, primaryButton, renderMemberFrame } from "~/email/lib/member-frame";
import type { AuthEmailParts } from "~/email/lib/auth-email";

export { escapeAttr };

export type EmailFooter = "notifications" | "transactional" | "none";

export type EmailLayoutArgs = {
  bodyHtml: string;
  preheader?: string | null;
  cta?: { href: string; label: string } | null;
  footer?: EmailFooter;
  settingsPath?: string;
  baseUrl: string;
  envNotice?: string | null;
  headline?: string | null;
  blocksSeed?: string;
};

export function renderEmailDocument(args: EmailLayoutArgs): string {
  const cta = args.cta ? `<div style="margin:16px 0 0;">${primaryButton(args.cta)}</div>` : "";
  return renderMemberFrame({
    headline: args.headline ?? "",
    contentHtml: `${args.bodyHtml}\n${cta}`,
    preheader: args.preheader,
    baseUrl: args.baseUrl,
    settingsPath: args.settingsPath,
    settingsLink: (args.footer ?? "notifications") === "notifications",
    blocksSeed: args.blocksSeed,
    envNotice: args.envNotice,
  });
}

export type FramedEmailOptions = { footer?: EmailFooter; blocksSeed?: string; headline?: string };

export function renderFramedEmailAt(
  baseUrl: string,
  parts: AuthEmailParts,
  opts?: FramedEmailOptions,
): { subject: string; html: string; text: string } {
  const footer = opts?.footer ?? "transactional";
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
