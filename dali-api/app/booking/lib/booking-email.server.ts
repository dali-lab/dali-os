import { drainNow, enqueueOutbound } from "~/lib/outbound.server";
import { bookingKey, type BookingEmailKind } from "~/lib/outbound-keys.server";
import { renderEmailTemplate } from "~/email/lib/templates.server";
import { emailTemplateDef, type EmailTemplateKey } from "~/email/lib/registry";
import { renderAuthEmail, renderFramedEmail } from "~/email/lib/layout.server";
import { bookingCodeEmail } from "~/email/lib/auth-email";
import { escapeAttr } from "~/email/lib/layout";
import { htmlToPlainText } from "~/lib/email";
import { notify } from "~/lib/notify.server";
import { bookingPageUrl, manageUrlFor } from "~/lib/booking-urls.server";
import { bookingDetail, bookingTimeText } from "~/booking/lib/format";
import { HOLD_TTL_SECONDS } from "~/booking/lib/types";
import { freshKey } from "~/lib/outbound-keys.server";

export type GuestEmailKind = Extract<
  BookingEmailKind,
  "guest.confirmed" | "guest.rescheduled" | "guest.cancelled" | "guest.cancelled-by-host"
>;

export type BookingMailContext = {
  bookingId: string;
  guestName: string;
  guestEmail: string;
  guestTimezone: string;
  start: Date;
  durationMin: number;
  linkTitle: string;
  hostName: string;
  hostEmail: string;
  hostTimezone: string;
  hostPath: string;
  where: string | null;
};


const GUEST_TEMPLATE: Record<GuestEmailKind, EmailTemplateKey> = {
  "guest.confirmed": "booking.guest.confirmed",
  "guest.rescheduled": "booking.guest.rescheduled",
  "guest.cancelled": "booking.guest.cancelled",
  "guest.cancelled-by-host": "booking.guest.cancelled-by-host",
};

// A host cancel can come from deleting the link, after which its image route 404s.
const SHOWS_ART_STRIP: ReadonlySet<GuestEmailKind> = new Set(["guest.confirmed", "guest.rescheduled", "guest.cancelled"]);

export const artStripHtml = (pageUrl: string) =>
  `<img src="${escapeAttr(`${pageUrl}/art-strip.png`)}" width="536" height="28" alt="" style="display:block;width:100%;max-width:536px;height:auto;border:0;margin:0 0 24px;">`;

const NO_DETAILS = "The Google Calendar invite has the details.";

export async function sendGuestEmail(args: {
  kind: GuestEmailKind;
  ctx: BookingMailContext & { slug: string };
  manageToken?: string;
  previousStart?: Date;
  hostNote?: string | null;
  revision?: string;
}): Promise<void> {
  const { ctx } = args;
  const templateKey = GUEST_TEMPLATE[args.kind];
  const rendered = await renderEmailTemplate(templateKey, {
    guestName: ctx.guestName,
    hostName: ctx.hostName,
    linkTitle: ctx.linkTitle,
    bookingTime: bookingTimeText(ctx.start, ctx.guestTimezone),
    previousTime: args.previousStart ? bookingTimeText(args.previousStart, ctx.guestTimezone) : "",
    meetingUrl: ctx.where?.trim() || NO_DETAILS,
    manageUrl: args.manageToken ? manageUrlFor(args.manageToken) : "",
    bookingPageUrl: bookingPageUrl(ctx.hostPath, ctx.slug),
    hostNote: args.hostNote?.trim() ?? "",
  });
  if (!rendered) return;
  const mail = renderFramedEmail(
    {
      subject: rendered.subject,
      preheader: rendered.subject,
      bodyHtml: SHOWS_ART_STRIP.has(args.kind) ? artStripHtml(bookingPageUrl(ctx.hostPath, ctx.slug)) + rendered.html : rendered.html,
      text: htmlToPlainText(rendered.html),
    },
    { footer: emailTemplateDef(templateKey).footer },
  );
  const { id } = await enqueueOutbound({
    channel: "email",
    purpose: emailTemplateDef(templateKey).purpose,
    dedupKey: bookingKey(ctx.bookingId, args.kind, args.revision),
    target: ctx.guestEmail,
    subject: mail.subject,
    bodyHtml: mail.html,
    bodyText: mail.text,
    eventType: "booking.guest",
    replyTo: ctx.hostEmail,
  });
  await drainNow([id]);
}

export async function sendBookingCode(args: {
  bookingId: string;
  email: string;
  code: string;
  hostName: string;
}): Promise<void> {
  const mail = renderAuthEmail(bookingCodeEmail({ code: args.code, hostName: args.hostName, holdSeconds: HOLD_TTL_SECONDS }));
  const { id } = await enqueueOutbound({
    channel: "email",
    purpose: "General",
    dedupKey: freshKey("booking.code", args.bookingId),
    target: args.email,
    subject: mail.subject,
    bodyHtml: mail.html,
    bodyText: mail.text,
    eventType: "booking.code",
  });
  await drainNow([id]);
}

export async function notifyHost(args: {
  kind: "created" | "rescheduled" | "cancelled";
  hostUserId: string;
  ctx: BookingMailContext;
  note?: string | null;
  previousStart?: Date;
  revision?: string;
}): Promise<void> {
  const { ctx } = args;
  const detail =
    args.kind === "cancelled"
      ? `${bookingTimeText(ctx.start, ctx.hostTimezone)} opened up. ${ctx.guestEmail}`
      : args.kind === "rescheduled" && args.previousStart
        ? `Now ${bookingTimeText(ctx.start, ctx.hostTimezone)}, was ${bookingTimeText(args.previousStart, ctx.hostTimezone)} · ${ctx.guestEmail}`
        : bookingDetail({
            start: ctx.start,
            durationMin: ctx.durationMin,
            hostTimezone: ctx.hostTimezone,
            guestEmail: ctx.guestEmail,
            note: args.note,
          });
  const detailWithNote =
    args.kind === "cancelled" && args.note?.trim() ? `${detail} · "${args.note.trim()}"` : detail;
  await notify({
    eventType: `booking.${args.kind}`,
    message: {
      vars: { personName: ctx.guestName, itemTitle: ctx.linkTitle, itemDetail: detailWithNote },
      link: "/calendar",
      dedupKey: bookingKey(ctx.bookingId, `host.${args.kind}`, args.revision),
    },
    recipients: [{ userId: args.hostUserId }],
  });
}
