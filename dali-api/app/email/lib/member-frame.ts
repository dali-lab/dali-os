import { escapeAttr } from "~/email/lib/escape";
import { footerBlockIndex } from "~/email/lib/footer-blocks";

export const MEMBER_COLORS = {
  nav: "#f1f4f8",
  card: "#fffffe",
  tint: "#f1f4f8",
  well: "#e3e9f0",
  border: "#ccd7e2",
  fg: "#13293a",
  grey: "#4d5c69",
  muted: "#586a7b",
  accent: "#2f5fb5",
  teal: "#00adab",
  buttonText: "#fffffe",
};

const C = MEMBER_COLORS;

export const MEMBER_FONT = "Mulish,-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
const WORDMARK_FONT = "'Plus Jakarta Sans',-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
const WIDTH = 600;

export const DEFAULT_SETTINGS_PATH = "/settings/notifications";

export function smallCaps(text: string, color: string = C.muted, tag: "div" | "span" = "div"): string {
  return `<${tag} class="mf-muted" style="font-family:${MEMBER_FONT};font-size:11px;line-height:16px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:${color};">${escapeAttr(text)}</${tag}>`;
}

export function primaryButton(cta: { href: string; label: string }): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table;margin:0 8px 8px 0;"><tr><td align="center" bgcolor="${C.accent}" style="background:${C.accent};border-radius:8px;"><a href="${escapeAttr(cta.href)}" style="display:inline-block;padding:11px 20px;font-family:${MEMBER_FONT};font-size:14px;line-height:20px;font-weight:700;color:${C.buttonText};text-decoration:none;">${escapeAttr(cta.label)}</a></td></tr></table>`;
}

export function secondaryButton(cta: { href: string; label: string }): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-table;margin:0 8px 8px 0;"><tr><td align="center" class="mf-outline" style="border:1px solid ${C.border};border-radius:8px;"><a class="mf-fg" href="${escapeAttr(cta.href)}" style="display:inline-block;padding:10px 20px;font-family:${MEMBER_FONT};font-size:14px;line-height:20px;font-weight:700;color:${C.fg};text-decoration:none;">${escapeAttr(cta.label)}</a></td></tr></table>`;
}

export const FOOTER_TEXT = "DALI Lab · Dartmouth College";

export function footerText(settingsUrl?: string | null): string {
  return settingsUrl ? `Notification settings: ${settingsUrl}\n${FOOTER_TEXT}` : FOOTER_TEXT;
}

export type MemberFrameArgs = {
  headline?: string;
  contentHtml: string;
  preheader?: string | null;
  baseUrl: string;
  settingsPath?: string;
  settingsLink?: boolean;
  blocksSeed?: string;
  envNotice?: string | null;
};

export function renderMemberFrame(args: MemberFrameArgs): string {
  const base = args.baseUrl.replace(/\/$/, "");
  const settings = escapeAttr(`${base}${args.settingsPath ?? DEFAULT_SETTINGS_PATH}`);
  const blocks = `${base}/email-blocks/${footerBlockIndex(args.blocksSeed ?? "dali")}.png`;
  const settingsCell =
    args.settingsLink === false
      ? ""
      : `<td align="right" valign="middle"><a class="mf-accent" href="${settings}" style="font-family:${MEMBER_FONT};font-size:12px;line-height:18px;font-weight:700;color:${C.accent};text-decoration:none;">Notification settings</a></td>`;
  const preheader = args.preheader
    ? `<div style="display:none;font-size:1px;color:${C.card};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${args.preheader}${"&zwnj;&nbsp;".repeat(30)}</div>`
    : "";

  return `<!DOCTYPE html>
<html lang="en" dir="ltr" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>DALI OS</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
:root { color-scheme: light dark; supported-color-schemes: light dark; }
body { margin:0; padding:0; width:100% !important; }
img { border:0; outline:none; text-decoration:none; }
a { color:${C.accent}; }
@media (prefers-color-scheme: dark) {
  .mf-accent:not([class^="x_"]) { color:#8fb6f2 !important; }
  .mf-page:not([class^="x_"]) { background:#1e1e24 !important; }
  .mf-card:not([class^="x_"]) { background:#2a2a32 !important; border-color:#3f3f48 !important; }
  .mf-tint:not([class^="x_"]) { background:#25252c !important; border-color:#3f3f48 !important; }
  .mf-body:not([class^="x_"]) { color:#bababa !important; }
  .mf-body:not([class^="x_"]) p a, .mf-body:not([class^="x_"]) li a { color:#8fb6f2 !important; }
  .mf-fg:not([class^="x_"]), .mf-fg:not([class^="x_"]) * { color:#ececf0 !important; }
  .mf-grey:not([class^="x_"]), .mf-grey:not([class^="x_"]) * { color:#bababa !important; }
  .mf-muted:not([class^="x_"]), .mf-muted:not([class^="x_"]) * { color:#a0a0ac !important; }
  .mf-outline:not([class^="x_"]) { border-color:#3f3f48 !important; }
}
[data-ogsc] .mf-accent { color:#8fb6f2 !important; }
[data-ogsc] .mf-page { background:#1e1e24 !important; }
[data-ogsc] .mf-card { background:#2a2a32 !important; }
[data-ogsc] .mf-tint { background:#25252c !important; }
[data-ogsc] .mf-body { color:#bababa !important; }
[data-ogsc] .mf-body p a, [data-ogsc] .mf-body li a { color:#8fb6f2 !important; }
[data-ogsc] .mf-fg, [data-ogsc] .mf-fg * { color:#ececf0 !important; }
[data-ogsc] .mf-grey, [data-ogsc] .mf-grey * { color:#bababa !important; }
[data-ogsc] .mf-muted, [data-ogsc] .mf-muted * { color:#a0a0ac !important; }
@media only screen and (max-width: 620px) {
  .mf-pad { padding-left:20px !important; padding-right:20px !important; }
}
</style>
</head>
<body class="mf-page" style="margin:0;padding:0;background:${C.nav};">
${args.envNotice ?? ""}${preheader}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="mf-page" style="background:${C.nav};">
<tr><td align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" width="${WIDTH}"><tr><td><![endif]-->
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="mf-card" style="max-width:${WIDTH}px;background:${C.card};border:1px solid ${C.border};border-radius:12px;">
<tr><td class="mf-pad mf-accent" style="padding:28px 28px 0;font-family:${WORDMARK_FONT};font-size:18px;line-height:24px;font-weight:600;color:${C.accent};">dali.os</td></tr>
<tr><td class="mf-pad mf-body" style="padding:20px 28px 28px;font-family:${MEMBER_FONT};font-size:15px;line-height:23px;color:${C.grey};">
${args.headline ? `<h1 class="mf-fg" style="margin:0 0 16px;font-family:${MEMBER_FONT};font-size:24px;line-height:30px;font-weight:800;color:${C.fg};">${escapeAttr(args.headline)}</h1>` : ""}
${args.contentHtml}
</td></tr>
<tr><td class="mf-pad mf-tint" bgcolor="${C.tint}" style="padding:16px 28px;background:${C.tint};border-top:1px solid ${C.well};border-radius:0 0 12px 12px;font-family:${MEMBER_FONT};font-size:12px;line-height:18px;color:${C.grey};">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
<td valign="middle" width="39" style="width:39px;"><img src="${escapeAttr(blocks)}" width="39" height="39" alt="" style="display:block;border:0;"></td>
<td valign="middle" style="padding-left:12px;font-family:${MEMBER_FONT};"><div class="mf-fg" style="font-size:13px;line-height:18px;font-weight:800;color:${C.fg};">DALI Lab</div><div class="mf-muted" style="font-size:12px;line-height:18px;color:${C.muted};">Dartmouth College &middot; Hanover, NH</div></td>
${settingsCell}
</tr></table>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}
