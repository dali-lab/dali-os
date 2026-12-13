import { decodeEntities, htmlToPlainText, stripTags } from "~/lib/email";

import { escapeAttr, renderFramedEmailAt } from "~/email/lib/layout";
import { renderMemberEmailDocument } from "~/email/lib/member-email";
import { MEMBER_COLORS as C, MEMBER_FONT, primaryButton, secondaryButton } from "~/email/lib/member-frame";
import { notificationCopyDef, type NotificationCopyKey } from "~/email/lib/notification-copy";
import { NOTIFY_KEY_PREFIX, emailTemplateDef, type EmailTemplateKey } from "~/email/lib/registry";

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e]);
const plain = (s: string) => decodeEntities(stripTags(s)).trim();

const MONO = "'SFMono-Regular',Menlo,Consolas,monospace";
const LINK = /<a\b[^>]*\bhref="([^"]+)"[^>]*>([^<]+)<\/a>/;
const BUTTON_LINE = new RegExp(`^\\s*${LINK.source}(?:\\s*(?:&middot;|·|\\|)?\\s*${LINK.source})?\\s*$`);
const DETAIL_LINE = /^\s*([^<:]{1,24}):\s+(\S[\s\S]*)$/;
const GREETING = /^(Hi|Hello|Hey|Dear)\b[^<]{0,48},$/;
const EMPTY_LINK = /<a\b[^>]*\bhref=""[^>]*>[^<]*<\/a>/g;
const LOOSE_SEPARATOR = /^\s*(?:&middot;|·|\|)\s*|\s*(?:&middot;|·|\|)\s*$/g;
const EMPTY_DETAIL = /^\s*[^<:]{1,24}:\s*$/;

function buttons(line: string, caption: string | undefined): string {
  const m = line.match(BUTTON_LINE)!;
  const first = primaryButton({ href: decode(m[1]), label: plain(m[2]) });
  const second = m[3] ? secondaryButton({ href: decode(m[3]), label: plain(m[4]) }) : "";
  const note = caption
    ? `<td valign="middle" class="mf-muted" style="padding:0 0 8px 2px;font-family:${MEMBER_FONT};font-size:13px;line-height:18px;color:${C.muted};">${caption.trim()}</td>`
    : "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 16px;"><tr><td valign="middle">${first}</td>${second ? `<td valign="middle">${second}</td>` : ""}${note}</tr></table>`;
}

function details(lines: string[]): string {
  const rows = lines
    .map((line) => {
      const [, label, value] = line.match(DETAIL_LINE)!;
      return `<tr><td valign="top" width="92" class="mf-muted" style="width:92px;padding:5px 16px 5px 0;font-family:${MEMBER_FONT};font-size:13px;line-height:20px;font-weight:700;color:${C.muted};">${label.trim()}</td><td valign="top" class="mf-fg" style="padding:5px 0;font-family:${MEMBER_FONT};font-size:15px;line-height:20px;color:${C.fg};">${value.trim()}</td></tr>`;
    })
    .join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:4px 0 16px;"><tr><td class="mf-tint" bgcolor="${C.tint}" style="background:${C.tint};border-radius:10px;padding:13px 20px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${rows}</table></td></tr></table>`;
}

function signOff(lines: string[]): string {
  const signer = lines.findIndex((l) => !plain(l).endsWith(","));
  const parts = lines.map((line, i) => {
    if (i < signer || signer === -1) return `<div style="color:${C.grey};">${line}</div>`;
    if (i === signer) return `<div class="mf-fg" style="font-weight:700;color:${C.fg};">${line}</div>`;
    return `<div class="mf-muted" style="margin-top:2px;font-size:13px;line-height:20px;color:${C.muted};">${line}</div>`;
  });
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:8px 0 0;"><tr><td class="mf-outline" style="border-top:1px solid ${C.well};padding:16px 0 0;font-family:${MEMBER_FONT};font-size:15px;line-height:22px;">${parts.join("")}</td></tr></table>`;
}

const isSignOff = (lines: string[]) =>
  lines.length === 1
    ? plain(lines[0]).length > 0 && plain(lines[0]).length <= 40 && !/[.!?:]$/.test(plain(lines[0]))
    : lines.length <= 3 && lines.every((l) => plain(l).length > 0 && plain(l).length <= 60);

export function dropBlanks(html: string): string {
  return html
    .replace(/<p>([\s\S]*?)<\/p>/g, (_, inner: string) => {
      const lines = inner
        .replace(EMPTY_LINK, "")
        .split(/<br\s*\/?>/)
        .map((l) => l.replace(LOOSE_SEPARATOR, ""))
        .filter((l) => l.trim() && !EMPTY_DETAIL.test(l));
      return lines.length ? `<p>${lines.join("<br/>")}</p>` : "";
    })
    .replace(/\n{2,}/g, "\n");
}

export function letterBody(source: string): string {
  const html = dropBlanks(source);
  const total = [...html.matchAll(/<p>([\s\S]*?)<\/p>/g)].length;
  let i = -1;
  return html
    .replace(/<p>([\s\S]*?)<\/p>/g, (_, inner: string) => {
      i++;
      const lines = inner.split(/<br\s*\/?>/);
      if (BUTTON_LINE.test(lines[0]) && lines.length <= 2) return buttons(lines[0], lines[1]);
      if (lines.length >= 2 && lines.every((l) => DETAIL_LINE.test(l))) return details(lines);
      if (i === total - 1 && i > 0 && isSignOff(lines)) return signOff(lines);
      if (i === 0 && lines.length === 1 && GREETING.test(plain(inner)))
        return `<p class="mf-fg" style="margin:0 0 14px;color:${C.fg};">${inner}</p>`;
      return `<p style="margin:0 0 14px;">${inner}</p>`;
    })
    .replace(/<code>/g, `<code style="font-family:${MONO};font-size:14px;">`);
}

const PREVIEW_MAX = 140;

export function previewLine(html: string, fallback: string): string {
  const lines = [...dropBlanks(html).matchAll(/<p>([\s\S]*?)<\/p>/g)].flatMap((m) => m[1].split(/<br\s*\/?>/));
  if (lines.length > 0 && GREETING.test(plain(lines[0]))) lines.shift();
  const flat = lines.map(plain).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  return escapeAttr(flat ? flat.slice(0, PREVIEW_MAX) : fallback);
}

export function renderTemplateMailAt(
  baseUrl: string,
  key: EmailTemplateKey,
  rendered: { subject: string; html: string },
): { subject: string; html: string; text: string } {
  if (key.startsWith(NOTIFY_KEY_PREFIX)) {
    const copyKey = key.slice(NOTIFY_KEY_PREFIX.length) as NotificationCopyKey;
    const mail = renderMemberEmailDocument({
      title: rendered.subject,
      bodyHtml: rendered.html,
      blocksSeed: notificationCopyDef(copyKey).eventType,
      baseUrl,
    });
    return { subject: rendered.subject, ...mail };
  }
  return renderFramedEmailAt(
    baseUrl,
    {
      subject: rendered.subject,
      preheader: previewLine(rendered.html, rendered.subject),
      bodyHtml: letterBody(rendered.html),
      text: htmlToPlainText(dropBlanks(rendered.html)),
    },
    { footer: emailTemplateDef(key).footer, blocksSeed: key, headline: rendered.subject },
  );
}
