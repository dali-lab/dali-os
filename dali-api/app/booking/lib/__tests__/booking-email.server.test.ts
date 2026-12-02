import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {}, Prisma: {} }));
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn(async () => ({ id: "om1", deduped: false })),
  drainNow: vi.fn(async () => {}),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn(async () => ({ inApp: 1, emailed: 1, slackDmed: 0 })) }));
vi.mock("~/email/lib/templates.server", () => ({
  renderEmailTemplate: vi.fn(async (_key: string, vars: Record<string, string>) => ({
    subject: `subject ${vars.hostName}`,
    html: `<p>${JSON.stringify(vars)}</p>`,
  })),
}));

import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { notify } from "~/lib/notify.server";
import { renderEmailTemplate } from "~/email/lib/templates.server";
import { EMAIL_TEMPLATES, emailTemplateDef } from "~/email/lib/registry";
import { renderEmail } from "~/lib/email";
import { extractPlaceholders } from "~/lib/template-variables";
import { NOTIFICATION_COPY } from "~/email/lib/notification-copy";
import { EVENT_TYPES } from "~/lib/notification-events";
import { FEATURE_FLAGS } from "~/lib/feature-flags";
import { notifyHost, sendBookingCode, sendGuestEmail, type BookingMailContext } from "~/booking/lib/booking-email.server";

const ctx: BookingMailContext & { slug: string } = {
  bookingId: "b1",
  guestName: "Grace Hopper",
  guestEmail: "grace@example.edu",
  guestTimezone: "America/Los_Angeles",
  start: new Date("2026-12-07T15:00:00Z"),
  durationMin: 30,
  linkTitle: "General meeting",
  hostName: "Ada Lovelace",
  hostEmail: "ada@dali.example.edu",
  hostTimezone: "America/New_York",
  hostPath: "ada",
  where: "Google Meet",
  joinUrl: "https://meet.google.com/abc",
  slug: "general",
};
const TOKEN = "SECRET-manage-token-value";

beforeEach(() => vi.clearAllMocks());

describe("guest emails", () => {
  it("sends through the outbox with a token-free key, Reply-To the host and the general sender", async () => {
    await sendGuestEmail({ kind: "guest.confirmed", ctx, manageToken: TOKEN });
    const sent = vi.mocked(enqueueOutbound).mock.calls[0][0];
    expect(sent).toMatchObject({
      channel: "email",
      purpose: "General",
      dedupKey: "booking:b1:guest.confirmed",
      target: "grace@example.edu",
      replyTo: "ada@dali.example.edu",
    });
    expect(sent.dedupKey).not.toContain(TOKEN);
    expect(vi.mocked(drainNow)).toHaveBeenCalledWith(["om1"]);
  });

  it("puts the manage link in the body but never in the key or subject", async () => {
    await sendGuestEmail({ kind: "guest.confirmed", ctx, manageToken: TOKEN });
    const sent = vi.mocked(enqueueOutbound).mock.calls[0][0];
    expect(sent.bodyHtml).toContain(`/book/manage/${TOKEN}`);
    expect(sent.subject).not.toContain(TOKEN);
    expect(sent.dedupKey).not.toContain("manage");
  });

  it("restates the time in the guest's zone and never carries the guest's note", async () => {
    await sendGuestEmail({ kind: "guest.confirmed", ctx: { ...ctx, ...({ note: "About the kiosk" } as object) }, manageToken: TOKEN });
    const [, vars] = vi.mocked(renderEmailTemplate).mock.calls[0];
    expect(vars.bookingTime).toMatch(/^Monday, December 7 at 7:00 AM P[SD]?T$/);
    expect(JSON.stringify(vars)).not.toContain("kiosk");
    expect(Object.keys(vars)).not.toContain("guestNote");
    expect(vars.bookingPageUrl).toMatch(/\/book\/ada\/general$/);
  });

  it("falls back to a note about the invite when there is no place", async () => {
    await sendGuestEmail({ kind: "guest.confirmed", ctx: { ...ctx, where: null, joinUrl: null }, manageToken: TOKEN });
    const vars = vi.mocked(renderEmailTemplate).mock.calls[0][1];
    expect(vars.location).toContain("Google Calendar invite");
    expect(vars.meetingUrl).toBe("");
  });

  it("passes the place as the location and the Meet link as the join button", async () => {
    await sendGuestEmail({ kind: "guest.confirmed", ctx, manageToken: TOKEN });
    const vars = vi.mocked(renderEmailTemplate).mock.calls[0][1];
    expect(vars.location).toBe("Google Meet");
    expect(vars.meetingUrl).toBe("https://meet.google.com/abc");
  });

  it("keys a reschedule by revision so every move sends, and a retry does not double send", async () => {
    await sendGuestEmail({
      kind: "guest.rescheduled",
      ctx,
      manageToken: TOKEN,
      previousStart: new Date("2026-12-06T15:00:00Z"),
      revision: "29000000",
    });
    expect(vi.mocked(enqueueOutbound).mock.calls[0][0].dedupKey).toBe("booking:b1:guest.rescheduled:29000000");
    expect(vi.mocked(renderEmailTemplate).mock.calls[0][1].previousTime).toContain("Sunday, December 6");
  });

  it("passes the host's cancel note and no manage link on a host cancellation", async () => {
    await sendGuestEmail({ kind: "guest.cancelled-by-host", ctx, hostNote: " Sorry, travelling " });
    const [key, vars] = vi.mocked(renderEmailTemplate).mock.calls[0];
    expect(key).toBe("booking.guest.cancelled-by-host");
    expect(vars.hostNote).toBe("Sorry, travelling");
    expect(vars.manageUrl).toBe("");
    expect(vi.mocked(enqueueOutbound).mock.calls[0][0].dedupKey).toBe("booking:b1:guest.cancelled-by-host");
  });

  it.each(["guest.confirmed", "guest.rescheduled", "guest.cancelled"] as const)(
    "opens %s with the link's art strip image, kept out of the plain text",
    async (kind) => {
      await sendGuestEmail({ kind, ctx, manageToken: TOKEN, previousStart: new Date("2026-12-06T15:00:00Z") });
      const sent = vi.mocked(enqueueOutbound).mock.calls[0][0];
      expect(sent.bodyHtml).toMatch(/<img src="[^"]*\/book\/ada\/general\/art-strip\.png" width="536" height="28" alt=""/);
      expect(sent.bodyText).not.toContain("art-strip");
    },
  );

  it("leaves the art strip off a host cancellation, since a deleted link has no image", async () => {
    await sendGuestEmail({ kind: "guest.cancelled-by-host", ctx, hostNote: "Sorry" });
    expect(vi.mocked(enqueueOutbound).mock.calls[0][0].bodyHtml).not.toContain("art-strip");
  });

  it("sends nothing when an operator turned the template off", async () => {
    vi.mocked(renderEmailTemplate).mockResolvedValueOnce(null);
    await sendGuestEmail({ kind: "guest.cancelled", ctx });
    expect(enqueueOutbound).not.toHaveBeenCalled();
  });
});

describe("the sign-in style code email", () => {
  it("is not a registry template, uses a fresh key, and keeps the code out of the key", async () => {
    await sendBookingCode({ bookingId: "b1", email: "grace@example.edu", code: "482913", hostName: "Ada Lovelace" });
    const sent = vi.mocked(enqueueOutbound).mock.calls[0][0];
    expect(sent.dedupKey).toMatch(/^booking\.code:b1:/);
    expect(sent.dedupKey).not.toContain("482913");
    expect(sent.bodyText).toContain("482913");
    expect(sent.replyTo).toBeUndefined();
    expect(renderEmailTemplate).not.toHaveBeenCalled();
    expect(Object.keys(EMAIL_TEMPLATES).filter((k) => k.startsWith("booking.")).every((k) => k.startsWith("booking.guest."))).toBe(true);
  });
});

describe("host notifications", () => {
  const sent = () => vi.mocked(notify).mock.calls[0][0];

  it("tells the host who booked what, when, and the note", async () => {
    await notifyHost({ kind: "created", hostUserId: "host1", ctx, note: "About the kiosk" });
    expect(sent()).toMatchObject({
      eventType: "booking.created",
      recipients: [{ userId: "host1" }],
      message: { vars: { personName: "Grace Hopper", itemTitle: "General meeting" }, dedupKey: "booking:b1:host.created" },
    });
    const detail = sent().message.vars!.itemDetail;
    expect(detail).toContain("Monday, December 7 at 10:00 AM");
    expect(detail).toContain("grace@example.edu");
    expect(detail).toContain('"About the kiosk"');
    expect(sent().message.dedupKey).not.toMatch(/token/i);
  });

  it("shows old and new time on a reschedule and keys it by revision", async () => {
    await notifyHost({
      kind: "rescheduled",
      hostUserId: "host1",
      ctx,
      previousStart: new Date("2026-12-06T15:00:00Z"),
      revision: "29000000",
    });
    expect(sent().eventType).toBe("booking.rescheduled");
    expect(sent().message.vars!.itemDetail).toMatch(/Now .*Monday, December 7.*was .*Sunday, December 6/);
    expect(sent().message.dedupKey).toBe("booking:b1:host.rescheduled:29000000");
  });

  it("says the time that opened up on a cancellation, with the guest's note", async () => {
    await notifyHost({ kind: "cancelled", hostUserId: "host1", ctx, note: "Cannot make it" });
    expect(sent().eventType).toBe("booking.cancelled");
    expect(sent().message.vars!.itemDetail).toContain("opened up");
    expect(sent().message.vars!.itemDetail).toContain('"Cannot make it"');
  });
});

describe("copy and registration", () => {
  it("registers the three host events with in-app and email on and Slack off", () => {
    for (const type of ["booking.created", "booking.rescheduled", "booking.cancelled"] as const) {
      expect(EVENT_TYPES[type].defaults).toEqual({ inApp: true, desktop: true, slackDm: false, email: "Instant" });
    }
  });

  it("writes the host subjects as specified, without em dashes", () => {
    expect(NOTIFICATION_COPY["booking.created"].subject).toBe("{{personName}} booked {{itemTitle}}");
    expect(NOTIFICATION_COPY["booking.cancelled"].subject).toBe("{{personName}} cancelled {{itemTitle}}");
    for (const key of ["booking.created", "booking.rescheduled", "booking.cancelled"] as const) {
      expect(JSON.stringify(NOTIFICATION_COPY[key])).not.toContain("—");
    }
  });

  it("gates the feature behind a flag that ships off", () => {
    const flag = FEATURE_FLAGS.find((f) => f.key === "booking-links");
    expect(flag).toBeDefined();
    expect((flag as { defaultEnabled?: boolean }).defaultEnabled).toBeUndefined();
  });

  it.each(["booking.guest.confirmed", "booking.guest.rescheduled", "booking.guest.cancelled", "booking.guest.cancelled-by-host"] as const)(
    "%s declares every token it uses, renders its sample cleanly and is transactional with a default",
    (key) => {
      const def = emailTemplateDef(key);
      expect(def.footer).toBe("transactional");
      expect(def.purpose).toBe("General");
      expect(def.whenMissing).toBe("default");
      const defaults = def.defaults!;
      for (const token of [...extractPlaceholders(defaults.subject), ...extractPlaceholders(defaults.body)]) {
        expect(def.variables as readonly string[]).toContain(token);
      }
      const out = renderEmail(defaults, def.sample);
      expect(out.subject).not.toContain("{{");
      expect(out.html).not.toContain("{{");
      expect(`${defaults.subject}${defaults.body}`).not.toContain("—");
      expect(def.variables as readonly string[]).not.toContain("guestNote");
    },
  );

  it("escapes a hostile guest name in the body", () => {
    const def = emailTemplateDef("booking.guest.confirmed");
    const out = renderEmail(def.defaults!, { ...def.sample, guestName: "<img src=x onerror=alert(1)>" });
    expect(out.html).not.toContain("<img");
  });
});
