import { describe, expect, it } from "vitest";

import {
  signInLinkEmail,
  otpEmail,
  bookingCodeEmail,
  codeBlock,
  codeLead,
  verifyEmailEmail,
  humanDuration,
  MAGIC_LINK_TTL_SECONDS,
  EMAIL_OTP_TTL_SECONDS,
  VERIFY_EMAIL_TTL_SECONDS,
  type OtpPurpose,
} from "~/email/lib/auth-email";

const URL = "https://os.dali.dartmouth.edu/api/auth/magic-link/verify?token=abc";

describe("humanDuration", () => {
  it("prefers whole days, so a 7-day invite is not 168 hours", () => {
    expect(humanDuration(7 * 86_400)).toBe("7 days");
    expect(humanDuration(86_400)).toBe("1 day");
  });

  it("then whole hours", () => {
    expect(humanDuration(3600)).toBe("1 hour");
    expect(humanDuration(7200)).toBe("2 hours");
  });

  it("then minutes", () => {
    expect(humanDuration(600)).toBe("10 minutes");
    expect(humanDuration(60)).toBe("1 minute");
    expect(humanDuration(900)).toBe("15 minutes");
  });
});

describe("expiry copy is derived, not written", () => {
  // The regression this guards: the verification email stated no expiry at all
  // while expiring in an hour, and the sign-in link said "expires shortly" for a
  // 5-minute window. Both were BetterAuth defaults nobody had declared.
  it("states the sign-in link's real TTL", () => {
    const mail = signInLinkEmail({ url: URL });
    const expected = humanDuration(MAGIC_LINK_TTL_SECONDS);
    expect(mail.bodyHtml).toContain(`expires in ${expected}`);
    expect(mail.text).toContain(`expires in ${expected}`);
    expect(mail.bodyHtml).not.toContain("expires shortly");
  });

  it("states the code's real TTL", () => {
    const mail = otpEmail({ otp: "123456", purpose: "sign-in" });
    expect(mail.bodyHtml).toContain(`expires in ${humanDuration(EMAIL_OTP_TTL_SECONDS)}`);
  });

  it("states the verification link's real TTL rather than staying silent", () => {
    const mail = verifyEmailEmail({ url: URL });
    expect(mail.bodyHtml).toContain(`expires in ${humanDuration(VERIFY_EMAIL_TTL_SECONDS)}`);
  });
});

describe("otpEmail labels each purpose", () => {
  const cases: [OtpPurpose, string, string][] = [
    ["sign-in", "verification code", "to sign in to DALI OS"],
    ["email-verification", "verification code", "to confirm this email address"],
    ["forget-password", "password reset code", "to reset your DALI OS password"],
    ["change-email", "email change code", "to confirm your new email address"],
  ];

  for (const [purpose, phrase, action] of cases) {
    it(`describes ${purpose} as a ${phrase} ${action}`, () => {
      const mail = otpEmail({ otp: "123456", purpose });
      expect(mail.subject.toLowerCase()).toContain(phrase);
      expect(mail.bodyHtml).toContain(action);
      expect(mail.text).toContain(action);
    });
  }

  it("falls back to sign-in wording for an unrecognised type", () => {
    const mail = otpEmail({ otp: "123456", purpose: "something-new" as OtpPurpose });
    expect(mail.subject).toBe("Your DALI OS verification code");
  });
});

describe("code emails give mail apps what they need to offer a copy button", () => {
  const mails = [
    ...(["sign-in", "email-verification", "forget-password", "change-email"] as const).map((purpose) =>
      otpEmail({ otp: "424242", purpose }),
    ),
    bookingCodeEmail({ code: "424242", hostName: "Ada", holdSeconds: 600 }),
  ];

  it("keeps the code out of the subject and the preheader", () => {
    for (const mail of mails) {
      expect(mail.subject).toMatch(/ code$/);
      expect(mail.subject).not.toContain("424242");
      expect(mail.preheader).not.toContain("424242");
    }
  });

  it("opens the body with a visible verification code line before the code", () => {
    for (const mail of mails) {
      expect(mail.bodyHtml.startsWith(codeLead(mail.text.split("\n\n")[0]))).toBe(true);
      expect(mail.text.split("\n\n")[0]).toMatch(/^The verification code to .+ is:$/);
      expect(mail.text.split("\n\n")[1]).toBe("424242");
    }
  });

  it("has no headline, since the opening line says what the code is for", () => {
    for (const mail of mails) expect(mail.headline).toBeUndefined();
  });

  it("escapes the lead line", () => {
    expect(codeLead("<b>Ada</b>")).not.toContain("<b>");
  });

  it("carries the code in both parts", () => {
    const mail = otpEmail({ otp: "424242", purpose: "sign-in" });
    expect(mail.bodyHtml).toContain("424242");
    expect(mail.text).toContain("424242");
  });
});

describe("codes sit in their own section", () => {
  it("boxes the code in a dark-mode-aware cell", () => {
    const html = codeBlock("424242");
    expect(html).toMatch(/<td class="mf-tint mf-fg"[^>]*>424242<\/td>/);
    expect(html).toContain('bgcolor="#f3f6f9"');
  });

  it("keeps the digits unbroken so mail apps can recognise the code", () => {
    expect(codeBlock("424242")).toContain(">424242<");
  });

  it("escapes the code", () => {
    expect(codeBlock("<b>1</b>")).not.toContain("<b>1</b>");
  });

  it("is used by the sign-in and booking code emails", () => {
    expect(otpEmail({ otp: "424242", purpose: "sign-in" }).bodyHtml).toContain(codeBlock("424242"));
    expect(
      bookingCodeEmail({ code: "424242", hostName: "Ada", holdSeconds: 600 }).bodyHtml,
    ).toContain(codeBlock("424242"));
  });
});

describe("auth emails carry a usable text part", () => {
  it("puts the sign-in URL in the text, since there is no button", () => {
    expect(signInLinkEmail({ url: URL }).text).toContain(URL);
  });

  it("puts the verification URL in the text", () => {
    expect(verifyEmailEmail({ url: URL }).text).toContain(URL);
  });

  it("never ships markup in the text part", () => {
    for (const mail of [
      signInLinkEmail({ url: URL }),
      verifyEmailEmail({ url: URL }),
      otpEmail({ otp: "123456", purpose: "sign-in" }),
    ]) {
      expect(mail.text).not.toMatch(/<[a-z]/i);
      expect(mail.text.trim().length).toBeGreaterThan(0);
    }
  });
});
