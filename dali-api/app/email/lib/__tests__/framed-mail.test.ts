import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/app-env", () => ({ getFrontendUrl: () => "https://os.example.edu" }));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));

import { renderAuthEmail, renderFramedEmail } from "~/email/lib/layout.server";
import { bookingCodeEmail, otpEmail, signInLinkEmail, verifyEmailEmail } from "~/email/lib/auth-email";
import { renderTemplateMail } from "~/email/lib/template-mail.server";
import { letterBody, previewLine } from "~/email/lib/template-mail";
import { renderSlotMail } from "~/hiring/lib/slot-mail.server";
import { EMAIL_TEMPLATE_KEYS } from "~/email/lib/registry";
import type { TemplateSlot } from "~/hiring/lib/email-variables";

const isFramed = (html: string) => html.includes('class="mf-card"') && html.includes("email-blocks/");
const h1 = (html: string) => html.match(/<h1\b[^>]*>([^<]*)<\/h1>/)?.[1] ?? null;

describe("renderFramedEmail", () => {
  const parts = { subject: "Hi", bodyHtml: "<p>Body</p>", text: "Body", preheader: "Hi" };

  it("renders in the member frame with no settings link by default", () => {
    const mail = renderFramedEmail(parts);
    expect(isFramed(mail.html)).toBe(true);
    expect(mail.html).not.toContain("Notification settings");
  });

  it("offers the settings link only for the notifications footer", () => {
    const mail = renderFramedEmail(parts, { footer: "notifications" });
    expect(mail.html).toContain("https://os.example.edu/settings/notifications");
    expect(mail.text).toBe(
      "Body\n\nNotification settings: https://os.example.edu/settings/notifications\nDALI Lab · Dartmouth College",
    );
  });

  it("ends the plain text with the lab footer", () => {
    expect(renderFramedEmail(parts).text).toBe("Body\n\nDALI Lab · Dartmouth College");
  });

  it("takes the headline from the options before the parts", () => {
    expect(h1(renderFramedEmail({ ...parts, headline: "A" }, { headline: "B" }).html)).toBe("B");
    expect(h1(renderFramedEmail({ ...parts, headline: "A" }).html)).toBe("A");
    expect(h1(renderFramedEmail(parts).html)).toBeNull();
  });

  it("seeds the footer image from blocksSeed, defaulting to a fixed image", () => {
    const img = (html: string) => html.match(/email-blocks\/(\d+)\.png/)?.[1];
    expect(img(renderFramedEmail(parts).html)).toBe(img(renderFramedEmail(parts, { blocksSeed: "dali" }).html));
    const seen = new Set(
      Array.from({ length: 20 }, (_, i) => img(renderFramedEmail(parts, { blocksSeed: `k${i}` }).html)),
    );
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("auth mail", () => {
  it.each([
    ["sign-in code", otpEmail({ otp: "123456", purpose: "sign-in" }), null],
    ["verification code", otpEmail({ otp: "123456", purpose: "email-verification" }), null],
    ["password reset code", otpEmail({ otp: "123456", purpose: "forget-password" }), null],
    ["email change code", otpEmail({ otp: "123456", purpose: "change-email" }), null],
    ["booking code", bookingCodeEmail({ code: "123456", hostName: "Ada", holdSeconds: 600 }), null],
    ["sign-in link", signInLinkEmail({ url: "https://os.example.edu/x" }), "Sign in to DALI OS"],
    ["verify email", verifyEmailEmail({ url: "https://os.example.edu/x" }), "Verify your email"],
  ])("frames the %s mail with its headline, if any, and no settings link", (_name, parts, headline) => {
    const mail = renderAuthEmail(parts);
    expect(isFramed(mail.html)).toBe(true);
    expect(h1(mail.html)).toBe(headline);
    expect(mail.html).not.toContain("Notification settings");
  });

  it("draws the code box in the frame tint, not the old code class", () => {
    const { html } = renderAuthEmail(otpEmail({ otp: "123456", purpose: "sign-in" }));
    expect(html).toContain('class="mf-tint mf-fg"');
    expect(html).not.toContain("dali-code");
    expect(html).not.toContain("#52525b");
  });
});

describe("renderTemplateMail", () => {
  const rendered = { subject: "Welcome, Ada", html: "<p>Hello Ada</p>" };

  it("frames a feature template with its registry footer and no settings link", () => {
    const mail = renderTemplateMail("alumni.invite", rendered);
    expect(isFramed(mail.html)).toBe(true);
    expect(mail.html).not.toContain("Notification settings");
    expect(mail.text).toContain("Hello Ada");
    expect(mail.text.endsWith("DALI Lab · Dartmouth College")).toBe(true);
  });

  it("leads a feature template with its subject as the headline", () => {
    expect(h1(renderTemplateMail("alumni.invite", rendered).html)).toBe("Welcome, Ada");
  });

  it("turns a line that is only a link into the accent button", () => {
    const mail = renderTemplateMail("alumni.invite", {
      subject: "S",
      html: '<p>Hi</p>\n<p><a target="_blank" href="https://x.edu/i?a=1&amp;b=2">Sign in to DALI OS</a></p>',
    });
    expect(mail.html).toContain('bgcolor="#2f5fb5"');
    expect(mail.html).toMatch(/<a href="https:\/\/x\.edu\/i\?a=1&amp;b=2"[^>]*>Sign in to DALI OS<\/a>/);
    expect(mail.html).not.toContain('target="_blank"');
  });

  it("leaves links inside a sentence alone", () => {
    expect(letterBody('<p>Read <a href="https://x.edu">the guide</a> first.</p>')).toBe(
      '<p style="margin:0 0 14px;">Read <a href="https://x.edu">the guide</a> first.</p>',
    );
  });

  it("renders notify templates through the member email, with the settings link", () => {
    const mail = renderTemplateMail("notify:meeting.reminder", rendered);
    expect(isFramed(mail.html)).toBe(true);
    expect(h1(mail.html)).toBe("Welcome, Ada");
    expect(mail.html).toContain("Notification settings");
  });
});

describe("preview line", () => {
  const preheader = (html: string) => html.match(/<div style="display:none;[^>]*>([\s\S]*?)(?:&zwnj;|<\/div>)/)?.[1] ?? null;
  const invite = {
    subject: "DALI OS is open to alumni",
    html: '<p>Hi Alex,</p>\n<p>DALI OS now has a space for alumni.</p>\n<p><a href="https://x.edu/i">Open your invite</a></p>',
  };

  it("previews a template mail with its body after the greeting, not its subject", () => {
    expect(preheader(renderTemplateMail("alumni.invite", invite).html)).toBe(
      "DALI OS now has a space for alumni. Open your invite",
    );
  });

  it("leaves the rendered email the same apart from the preview line", () => {
    const strip = (html: string) => html.replace(/<div style="display:none;[\s\S]*?<\/div>/, "");
    const mail = renderTemplateMail("alumni.invite", invite);
    const before = renderFramedEmail(
      { subject: invite.subject, preheader: invite.subject, bodyHtml: letterBody(invite.html), text: "" },
      { blocksSeed: "alumni.invite", headline: invite.subject },
    );
    expect(strip(mail.html)).toBe(strip(before.html));
  });

  it("drops a greeting that shares a paragraph with the first sentence", () => {
    expect(previewLine("<p>Hi Ada,<br/>Join us as Panelist.</p>", "S")).toBe("Join us as Panelist.");
  });

  it("keeps a first line that is not a greeting", () => {
    expect(previewLine("<p>Hello there friends and family of the lab, welcome.</p>", "S")).toBe(
      "Hello there friends and family of the lab, welcome.",
    );
  });

  it("caps the preview at 140 characters and escapes it", () => {
    expect(previewLine(`<p>${"a".repeat(200)}</p>`, "S")).toHaveLength(140);
    expect(previewLine("<p>Tom &amp; Jerry &lt;3</p>", "S")).toBe("Tom &amp; Jerry &lt;3");
  });

  it("falls back to the subject when the body has only a greeting", () => {
    expect(previewLine("<p>Hi Ada,</p>", "Hello & welcome")).toBe("Hello &amp; welcome");
  });
});

describe("letterBody", () => {
  const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

  it("sets a greeting line in the heading colour", () => {
    expect(letterBody("<p>Dear Ada,</p>\n<p>Hello there.</p>")).toMatch(/^<p class="mf-fg"[^>]*>Dear Ada,<\/p>/);
  });

  it("does not treat a long first sentence as a greeting", () => {
    expect(letterBody("<p>Hi, thanks for applying to the lab this term and for all the work,</p>")).not.toContain("mf-fg");
  });

  it("turns a paragraph of Label: value lines into the details block", () => {
    const html = letterBody("<p>DALI email: <code>ada@example.edu</code><br/>Start: 26W</p>");
    expect(html).toContain('class="mf-tint"');
    expect(html).toMatch(/>DALI email<\/td>/);
    expect(html).toMatch(/>Start<\/td><td[^>]*>26W<\/td>/);
    expect(html).toContain("<code style=\"font-family:'SFMono-Regular'");
  });

  it("needs at least two Label: value lines for a details block", () => {
    expect(letterBody("<p>Note: this stays a sentence.</p>")).not.toContain("mf-tint");
  });

  it("puts a caption line beside the button", () => {
    const html = letterBody('<p><a href="https://x.edu">Sign in</a><br/>Link works once</p>');
    expect(html).toContain('bgcolor="#2f5fb5"');
    expect(text(html)).toBe("Sign in Link works once");
  });

  it("makes a second link on the line an outlined button", () => {
    const html = letterBody('<p><a href="https://a.edu">Join</a> <a href="https://b.edu">Reschedule</a></p>');
    expect(html).toMatch(/bgcolor="#2f5fb5"[\s\S]*>Join<\/a>/);
    expect(html).toMatch(/class="mf-outline"[\s\S]*>Reschedule<\/a>/);
  });

  it("sets a short closing paragraph as the sign-off above a hairline", () => {
    const html = letterBody("<p>Body.</p>\n<p>Best,<br/>DALI Hiring Team<br/>Questions? Reply to this email.</p>");
    expect(html).toContain("border-top:1px solid #eaeff5");
    expect(html).toMatch(/font-weight:700;[^>]*>DALI Hiring Team</);
    expect(html).toMatch(/font-size:13px;[^>]*>Questions\? Reply to this email\.</);
  });

  it("signs off with a lone short name", () => {
    expect(letterBody("<p>Body.</p>\n<p>Ada Lovelace</p>")).toMatch(/border-top[\s\S]*font-weight:700;[^>]*>Ada Lovelace</);
  });

  it("keeps a closing sentence as body text", () => {
    expect(letterBody("<p>Body.</p>\n<p>Thanks for being one of our first testers!</p>")).not.toContain("border-top");
  });

  it("drops a paragraph left empty by a blank variable, so the sign-off still lands last", () => {
    const html = letterBody("<p>Body.</p>\n<p></p>\n<p>Ada Lovelace</p>");
    expect(html).not.toMatch(/<p[^>]*><\/p>/);
    expect(html).toMatch(/border-top[\s\S]*>Ada Lovelace</);
  });

  it("leaves out a button whose link variable is blank, keeping the one beside it", () => {
    const html = letterBody('<p><a href="">Join Google Meet</a> <a href="https://b.edu">Reschedule</a><br>No sign-in needed</p>');
    expect(html).not.toContain("Join Google Meet");
    expect(html).toMatch(/bgcolor="#2f5fb5"[\s\S]*>Reschedule<\/a>/);
    expect(text(html)).toBe("Reschedule No sign-in needed");
  });

  it("drops a paragraph whose only link is blank", () => {
    expect(letterBody('<p>Body.</p>\n<p><a href="">Join</a></p>').trim()).toBe('<p style="margin:0 0 14px;">Body.</p>');
  });

  it("leaves out a detail line whose value is blank", () => {
    const html = letterBody("<p>When: Monday<br>Where: <br>What: Chat</p>");
    expect(html).toContain('class="mf-tint"');
    expect(html).not.toContain(">Where<");
  });

  it("keeps blank buttons and lines out of the plain text too", () => {
    const mail = renderTemplateMail("alumni.invite", { subject: "S", html: '<p>Hi</p>\n<p><a href="">Join</a></p>\n<p>When: Monday<br>Where: </p>' });
    expect(mail.text).not.toContain("Join");
    expect(mail.text).not.toContain("Where");
  });

  it("leaves a long closing paragraph as body text", () => {
    const html = letterBody(`<p>Body.</p>\n<p>${"A long closing sentence that runs on. ".repeat(3)}<br/>Second line</p>`);
    expect(html).not.toContain("border-top");
  });
});

describe("renderSlotMail", () => {
  const slots = EMAIL_TEMPLATE_KEYS.filter((k) => k.startsWith("hiring:")).map((k) => k.slice("hiring:".length));

  it("covers the hiring slots", () => {
    expect(slots.length).toBeGreaterThan(10);
  });

  it.each(slots)("frames %s as letter mail", (slot) => {
    const mail = renderSlotMail(slot as TemplateSlot, { subject: "Hello {{firstName}}", body: "Hi {{firstName}}" }, { firstName: "Ada" });
    expect(mail.subject).toBe("Hello Ada");
    expect(isFramed(mail.html)).toBe(true);
    expect(mail.html).toContain("Hi Ada");
    expect(mail.html).not.toContain("Notification settings");
    expect(mail.text).toMatch(/DALI Lab · Dartmouth College$/);
  });
});
