import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/app-env", () => ({ getFrontendUrl: () => "https://os.example.edu" }));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));

import { renderAuthEmail, renderFramedEmail } from "~/email/lib/layout.server";
import { bookingCodeEmail, otpEmail, signInLinkEmail, verifyEmailEmail } from "~/email/lib/auth-email";
import { linkLinesToButtons, renderSlotMail, renderTemplateMail } from "~/email/lib/template-mail.server";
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
    ["sign-in code", otpEmail({ otp: "123456", purpose: "sign-in" }), "Your sign-in code"],
    ["verification code", otpEmail({ otp: "123456", purpose: "email-verification" }), "Your verification code"],
    ["password reset code", otpEmail({ otp: "123456", purpose: "forget-password" }), "Your password reset code"],
    ["email change code", otpEmail({ otp: "123456", purpose: "change-email" }), "Your email change code"],
    ["booking code", bookingCodeEmail({ code: "123456", hostName: "Ada", holdSeconds: 600 }), "Your booking code"],
    ["sign-in link", signInLinkEmail({ url: "https://os.example.edu/x" }), "Sign in to DALI OS"],
    ["verify email", verifyEmailEmail({ url: "https://os.example.edu/x" }), "Verify your email"],
  ])("frames the %s mail with its headline and no settings link", (_name, parts, headline) => {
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
    const html = '<p>Read <a href="https://x.edu">the guide</a> first.</p>';
    expect(linkLinesToButtons(html)).toBe(html);
  });

  it("renders notify templates through the member email, with the settings link", () => {
    const mail = renderTemplateMail("notify:meeting.reminder", rendered);
    expect(isFramed(mail.html)).toBe(true);
    expect(h1(mail.html)).toBe("Welcome, Ada");
    expect(mail.html).toContain("Notification settings");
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
