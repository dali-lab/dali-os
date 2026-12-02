import { escapeAttr } from "~/email/lib/escape";
import { primaryButton, renderMemberFrame } from "~/email/lib/member-frame";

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
