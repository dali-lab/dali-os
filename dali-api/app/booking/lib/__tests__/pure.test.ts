import { describe, expect, it } from "vitest";
import { nextFreeSlug, slugify, validateSlug } from "~/booking/lib/slug";
import {
  deleteLinkSchema,
  holdRequestSchema,
  hostLinkInputSchema,
  manageActionSchema,
  verifyRequestSchema,
} from "~/booking/lib/schemas";
import { bookingDetail, bookingTimeText } from "~/booking/lib/format";
import {
  codeMatches,
  generateCode,
  generateManageToken,
  hashCode,
  hashManageToken,
} from "~/booking/lib/booking-crypto.server";
import { bookingKey, freshKey } from "~/lib/outbound-keys.server";
import { bookingCodeEmail, humanDuration } from "~/email/lib/auth-email";
import { HOLD_TTL_SECONDS } from "~/booking/lib/types";

describe("slugs", () => {
  it("makes a slug from a title", () => {
    expect(slugify("General meeting!")).toBe("general-meeting");
    expect(slugify("  Café  hours / Fall  ")).toBe("cafe-hours-fall");
  });

  it("accepts good slugs and names the problem with bad ones", () => {
    expect(validateSlug("general")).toBeNull();
    expect(validateSlug("a")).toBe("too_short");
    expect(validateSlug("x".repeat(49))).toBe("too_long");
    expect(validateSlug("Has Caps")).toBe("invalid");
    expect(validateSlug("-lead")).toBe("invalid");
    expect(validateSlug("double--dash")).toBe("invalid");
    expect(validateSlug("manage")).toBe("reserved");
  });

  it("finds the next free slug with a numeric suffix", () => {
    expect(nextFreeSlug("general", new Set())).toBe("general");
    expect(nextFreeSlug("general", new Set(["general"]))).toBe("general-2");
    expect(nextFreeSlug("general", new Set(["general", "general-2"]))).toBe("general-3");
  });

  it("keeps a suffixed slug inside the length limit", () => {
    const base = "x".repeat(48);
    const next = nextFreeSlug(base, new Set([base]));
    expect(next.length).toBeLessThanOrEqual(48);
    expect(next.endsWith("-2")).toBe(true);
  });
});

describe("request schemas", () => {
  it("accepts a minimal link and lowercases the slug", () => {
    const parsed = hostLinkInputSchema.parse({ title: " Intro ", slug: "Intro-Call" });
    expect(parsed.title).toBe("Intro");
    expect(parsed.slug).toBe("intro-call");
  });

  it("accepts custom lengths in steps of 5 up to 8 hours", () => {
    expect(hostLinkInputSchema.parse({ title: "x", durations: [5, 20, 120, 480] }).durations).toEqual([5, 20, 120, 480]);
  });

  it.each([
    [{ title: "" }],
    [{ title: "x", durations: [22] }],
    [{ title: "x", durations: [0] }],
    [{ title: "x", durations: [485] }],
    [{ title: "x", durations: [5, 10, 15, 20, 25, 30, 35, 40, 45] }],
    [{ title: "x", durations: [] }],
    [{ title: "x", seats: 0 }],
    [{ title: "x", windows: [{ dayOfWeek: 1, startMinute: 600, endMinute: 600 }] }],
    [{ title: "x", kind: "Team" }],
    [{ title: "x", maxDaysAhead: 0 }],
  ])("rejects %j", (input) => {
    expect(hostLinkInputSchema.safeParse(input).success).toBe(false);
  });

  it("normalizes a hold request's email and requires a timezone", () => {
    const ok = holdRequestSchema.parse({
      start: "2026-12-07T15:00:00.000Z",
      durationMin: 30,
      name: "Grace",
      email: " Grace@Example.EDU ",
      timezone: "America/New_York",
    });
    expect(ok.email).toBe("grace@example.edu");
    expect(holdRequestSchema.safeParse({ start: "2026-12-07T15:00:00.000Z", durationMin: 30 }).success).toBe(false);
    expect(
      holdRequestSchema.safeParse({ start: "2026-12-07T15:00:00.000Z", durationMin: 30, email: "nope", timezone: "UTC" }).success,
    ).toBe(false);
  });

  it("only takes a six digit code", () => {
    expect(verifyRequestSchema.safeParse({ bookingId: "b", code: "123456" }).success).toBe(true);
    expect(verifyRequestSchema.safeParse({ bookingId: "b", code: "12345" }).success).toBe(false);
    expect(verifyRequestSchema.safeParse({ bookingId: "b", code: "12345a" }).success).toBe(false);
  });

  it("parses manage actions and defaults delete to keeping bookings", () => {
    expect(manageActionSchema.parse({ action: "cancel" })).toEqual({ action: "cancel" });
    expect(manageActionSchema.safeParse({ action: "reschedule" }).success).toBe(false);
    expect(deleteLinkSchema.parse({}).upcoming).toBe("keep");
  });
});

describe("time copy", () => {
  it("writes the time in the given zone with a label", () => {
    const start = new Date("2026-04-08T18:00:00Z");
    expect(bookingTimeText(start, "America/New_York")).toMatch(/^Wednesday, April 8 at 2:00 PM (ET|EDT)$/);
    expect(bookingTimeText(start, "America/Los_Angeles")).toContain("11:00 AM");
  });

  it("builds the host detail line with the quoted note", () => {
    const detail = bookingDetail({
      start: new Date("2026-04-08T18:00:00Z"),
      durationMin: 30,
      hostTimezone: "America/New_York",
      guestEmail: "grace@example.edu",
      note: " Want to talk about the kiosk ",
    });
    expect(detail).toContain("30 minutes");
    expect(detail).toContain("grace@example.edu");
    expect(detail).toContain('"Want to talk about the kiosk"');
    expect(detail).not.toContain("—");
  });
});

describe("codes and tokens", () => {
  it("makes six digit codes", () => {
    for (let i = 0; i < 50; i++) expect(generateCode()).toMatch(/^\d{6}$/);
  });

  it("matches only the right code for the right booking", () => {
    const stored = hashCode("b1", "123456");
    expect(codeMatches("b1", "123456", stored)).toBe(true);
    expect(codeMatches("b1", "123457", stored)).toBe(false);
    expect(codeMatches("b2", "123456", stored)).toBe(false);
    expect(codeMatches("b1", "123456", null)).toBe(false);
    expect(stored).not.toContain("123456");
  });

  it("never stores the raw manage token", () => {
    const token = generateManageToken();
    expect(token.length).toBeGreaterThanOrEqual(30);
    expect(generateManageToken()).not.toBe(token);
    expect(hashManageToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashManageToken(token)).not.toContain(token);
  });
});

describe("outbox keys", () => {
  it("builds booking:<id>:<kind> keys, with a revision only when asked", () => {
    expect(bookingKey("b1", "guest.confirmed")).toBe("booking:b1:guest.confirmed");
    expect(bookingKey("b1", "guest.rescheduled", "123")).toBe("booking:b1:guest.rescheduled:123");
  });

  it("keeps the code email on a fresh key so a resend delivers", () => {
    expect(freshKey("booking.code", "b1")).not.toBe(freshKey("booking.code", "b1"));
  });
});

describe("bookingCodeEmail", () => {
  it("derives its expiry sentence from the hold time", () => {
    const mail = bookingCodeEmail({ code: "123456", hostName: "Ada Lovelace", holdSeconds: HOLD_TTL_SECONDS });
    expect(humanDuration(HOLD_TTL_SECONDS)).toBe("10 minutes");
    expect(mail.bodyHtml).toContain("10 minutes");
    expect(mail.text).toContain("10 minutes");
    expect(mail.text).toContain("123456");
    expect(mail.subject).toBe("Your DALI booking code: 123456");
  });

  it("escapes the host name", () => {
    const mail = bookingCodeEmail({ code: "123456", hostName: "<b>Ada</b>", holdSeconds: HOLD_TTL_SECONDS });
    expect(mail.bodyHtml).not.toContain("<b>Ada</b>");
  });
});
