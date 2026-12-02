import { bodyToHtml, sanitizeRichEmailHtml, htmlToPlainText } from "~/lib/email";

import { escapeAttr } from "~/email/lib/layout";
import {
  DEFAULT_SETTINGS_PATH,
  MEMBER_COLORS as C,
  MEMBER_FONT,
  primaryButton,
  renderMemberFrame,
  secondaryButton,
  smallCaps,
} from "~/email/lib/member-frame";

export type MemberEmailDetail = { label: string; value: string };
export type MemberEmailQuote = { text: string; by?: string | null; label?: string | null };
export type MemberEmailLink = { href: string; label: string };

export type MemberEmailArgs = {
  firstName?: string;
  title: string;
  body?: string | null;
  bodyHtml?: string | null;
  link?: string | null;
  linkLabel?: string | null;
  area?: string | null;
  eyebrowContext?: string | null;
  eyebrowIcon?: string | null;
  details?: readonly MemberEmailDetail[] | null;
  quote?: MemberEmailQuote | null;
  secondaryLink?: MemberEmailLink | null;
  // Callers whose body already stands on its own (announcements) leave the headline out.
  titleInBody?: boolean;
  settingsPath?: string;
  baseUrl: string;
};

const DEFAULT_CTA_LABEL = "Open in DALI OS";
const DEFAULT_AREA = "Notifications";

function resolveBody(args: MemberEmailArgs): string {
  if (args.bodyHtml) return sanitizeRichEmailHtml(args.bodyHtml);
  if (args.body) return bodyToHtml(args.body);
  return "";
}

function detailsHtml(details: readonly MemberEmailDetail[]): string {
  const rows = details
    .map(
      (d) =>
        `<tr><td valign="top" width="56" class="mf-muted" style="width:56px;padding:4px 12px 4px 0;font-family:${MEMBER_FONT};font-size:13px;line-height:22px;font-weight:700;color:${C.muted};">${escapeAttr(d.label)}</td><td valign="top" class="mf-fg" style="padding:4px 0;font-family:${MEMBER_FONT};font-size:15px;line-height:22px;color:${C.fg};">${escapeAttr(d.value)}</td></tr>`,
    )
    .join("\n");
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 16px;"><tr><td class="mf-tint" bgcolor="${C.tint}" style="background:${C.tint};border-radius:10px;padding:12px 16px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${rows}</table></td></tr></table>`;
}

function quoteLabel(quote: MemberEmailQuote): string | null {
  if (quote.label) return quote.label;
  return quote.by ? `${quote.by} wrote` : null;
}

function quoteHtml(quote: MemberEmailQuote): string {
  const label = quoteLabel(quote);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 16px;"><tr><td style="border-left:3px solid ${C.teal};padding:2px 0 2px 14px;">${label ? `<div style="margin:0 0 4px;">${smallCaps(label)}</div>` : ""}<div class="mf-fg" style="font-family:${MEMBER_FONT};font-size:15px;line-height:23px;color:${C.fg};">${escapeAttr(quote.text)}</div></td></tr></table>`;
}

export function renderMemberEmailDocument(args: MemberEmailArgs): {
  html: string;
  text: string;
} {
  const label = args.linkLabel || DEFAULT_CTA_LABEL;
  const body = resolveBody(args);
  const area = args.area ?? DEFAULT_AREA;
  const eyebrow = [area.toUpperCase(), args.eyebrowContext].filter(Boolean).join(" · ");
  const buttons = [
    args.link ? primaryButton({ href: args.link, label }) : "",
    args.secondaryLink ? secondaryButton(args.secondaryLink) : "",
  ].join("");

  const contentHtml = [
    body ? `<div class="mf-grey" style="margin:0 0 16px;color:${C.grey};">${body}</div>` : "",
    args.details?.length ? detailsHtml(args.details) : "",
    args.quote?.text ? quoteHtml(args.quote) : "",
    buttons ? `<div style="margin:8px 0 0;">${buttons}</div>` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const html = renderMemberFrame({
    areaLabel: area,
    eyebrow,
    eyebrowIcon: args.eyebrowIcon,
    headline: args.titleInBody === false ? "" : args.title,
    contentHtml,
    preheader: plainPreheader(body),
    baseUrl: args.baseUrl,
    settingsPath: args.settingsPath,
  });

  return { html, text: buildText(args, body, label) };
}

function plainPreheader(body: string): string | null {
  const flat = htmlToPlainText(body).replace(/\s+/g, " ").trim();
  return flat ? escapeAttr(flat.slice(0, 140)) : null;
}

// A text-only reader has no button, so links arrive as bare URLs.
function buildText(args: MemberEmailArgs, body: string, label: string): string {
  const parts: string[] = [];
  if (args.titleInBody !== false) parts.push(args.title);
  const plainBody = htmlToPlainText(body);
  if (plainBody) parts.push(plainBody);
  if (args.details?.length) parts.push(args.details.map((d) => `${d.label}: ${d.value}`).join("\n"));
  if (args.quote?.text) {
    const quoteBy = quoteLabel(args.quote);
    parts.push(`${quoteBy ? `${quoteBy}:\n` : ""}"${args.quote.text}"`);
  }
  if (args.link) parts.push(`${label}: ${args.link}`);
  if (args.secondaryLink) parts.push(`${args.secondaryLink.label}: ${args.secondaryLink.href}`);
  parts.push(`DALI OS · ${args.baseUrl}${args.settingsPath ?? DEFAULT_SETTINGS_PATH}`);
  return parts.join("\n\n");
}
