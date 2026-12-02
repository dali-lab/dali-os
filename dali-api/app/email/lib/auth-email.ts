// The sign-in and verification emails. Pure, so the copy can be tested without
// standing up the BetterAuth instance.
//
// These are the three emails most likely to be the first thing a new member or
// partner ever receives from us, and they carry a credential, so two rules:
//
//  1. The footer is "transactional" — no notification-settings link. A sign-in
//     code is not something anyone can switch off.
//  2. Every expiry sentence is derived from the TTL constant that actually
//     governs the credential, never hand-written. The two that used to hand-write
//     it had drifted: the verification mail claimed nothing at all while expiring
//     in an hour, and the magic link said "expires shortly" for a 5-minute window.
//
// Each builder returns the body and the parts around it rather than finished
// HTML, so the shared layout supplies the frame (see layout.server.ts)
// and the copy stays testable on its own.

import { escapeAttr } from "~/email/lib/escape";
import { MEMBER_COLORS as C } from "~/email/lib/member-frame";

// Declared here and passed to BetterAuth in betterauth.server.ts, so the real
// TTL and the sentence describing it come from one place. Previously these were
// BetterAuth's unset defaults, which is why the copy could drift.
export const MAGIC_LINK_TTL_SECONDS = 60 * 10;
export const EMAIL_OTP_TTL_SECONDS = 60 * 10;
export const VERIFY_EMAIL_TTL_SECONDS = 60 * 60;

// Largest whole unit wins, so a 7-day invite reads "7 days" rather than
// "168 hours" and a 10-minute code reads "10 minutes".
export function humanDuration(seconds: number): string {
  const DAY = 86_400;
  const HOUR = 3_600;
  if (seconds % DAY === 0) {
    const d = seconds / DAY;
    return `${d} day${d === 1 ? "" : "s"}`;
  }
  if (seconds % HOUR === 0) {
    const h = seconds / HOUR;
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  const m = Math.round(seconds / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
}

export type AuthEmailParts = {
  subject: string;
  bodyHtml: string;
  text: string;
  preheader: string;
  headline?: string;
  cta?: { href: string; label: string };
};

export function codeBlock(code: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 16px;"><tr><td class="mf-tint mf-fg" bgcolor="${C.tint}" style="background:${C.tint};border-radius:12px;padding:18px 22px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:32px;line-height:40px;font-weight:700;letter-spacing:6px;color:${C.fg};">${escapeAttr(code)}</td></tr></table>`;
}

export function mutedNote(text: string): string {
  return `<p class="mf-muted" style="margin:0;color:${C.muted};font-size:14px;">${text}</p>`;
}

export function codeFootnote(main: string, aside: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td class="mf-outline" style="border-top:1px solid ${C.well};padding:16px 0 0;"><p class="mf-grey" style="margin:0 0 4px;color:${C.grey};font-size:15px;line-height:23px;">${main}</p><p class="mf-muted" style="margin:0;color:${C.muted};font-size:13px;line-height:20px;">${aside}</p></td></tr></table>`;
}

const IGNORE = "If you didn't request this, you can ignore this email.";

export function signInLinkEmail(args: { url: string }): AuthEmailParts {
  const expiry = humanDuration(MAGIC_LINK_TTL_SECONDS);
  return {
    subject: "Your DALI OS sign-in link",
    preheader: `Sign in to DALI OS. Expires in ${expiry}.`,
    headline: "Sign in to DALI OS",
    cta: { href: args.url, label: "Sign in to DALI OS" },
    bodyHtml: [
      `<p style="margin:0 0 16px;">Use the button below to sign in to DALI OS.</p>`,
      mutedNote(`The link works once and expires in ${expiry}. ${IGNORE}`),
    ].join("\n"),
    text: [
      "Use the link below to sign in to DALI OS.",
      args.url,
      `The link works once and expires in ${expiry}. ${IGNORE}`,
    ].join("\n\n"),
  };
}

export const ALUMNI_INVITE_TTL_SECONDS = 60 * 86_400;

export function alumniInviteEmail(args: { url: string }): AuthEmailParts {
  const expiry = humanDuration(ALUMNI_INVITE_TTL_SECONDS);
  const ignore = "If you didn't expect this, you can ignore this email.";
  return {
    subject: "Your new DALI OS link",
    preheader: "Here is a new link to sign in to DALI OS.",
    headline: "Your new DALI OS link",
    cta: { href: args.url, label: "Sign in to DALI OS" },
    bodyHtml: [
      `<p style="margin:0 0 16px;">Here is a new link to sign in to DALI OS.</p>`,
      mutedNote(`The link works once and expires in ${expiry}. ${ignore}`),
    ].join("\n"),
    text: [
      "Here is a new link to sign in to DALI OS.",
      args.url,
      `The link works once and expires in ${expiry}. ${ignore}`,
    ].join("\n\n"),
  };
}

// One callback serves four BetterAuth OTP types. Labelling them all "sign-in
// code" meant a password-reset or email-change code arrived describing itself as
// something it wasn't.
export type OtpPurpose = "sign-in" | "email-verification" | "forget-password" | "change-email";

const OTP_COPY: Record<OtpPurpose, { subject: string; headline: string; lead: string; where: string }> = {
  "sign-in": {
    subject: "Your DALI OS sign-in code",
    headline: "Your sign-in code",
    lead: "Your DALI OS sign-in code is:",
    where: "Enter it on the sign-in page.",
  },
  "email-verification": {
    subject: "Your DALI OS verification code",
    headline: "Your verification code",
    lead: "Your DALI OS verification code is:",
    where: "Enter it to confirm this email address.",
  },
  "forget-password": {
    subject: "Your DALI OS password reset code",
    headline: "Your password reset code",
    lead: "Your DALI OS password reset code is:",
    where: "Enter it to choose a new password.",
  },
  "change-email": {
    subject: "Your DALI OS email change code",
    headline: "Your email change code",
    lead: "Your DALI OS email change code is:",
    where: "Enter it to confirm your new email address.",
  },
};

export function otpEmail(args: { otp: string; purpose: OtpPurpose }): AuthEmailParts {
  const copy = OTP_COPY[args.purpose] ?? OTP_COPY["sign-in"];
  const expiry = humanDuration(EMAIL_OTP_TTL_SECONDS);
  return {
    subject: copy.subject,
    headline: copy.headline,
    preheader: `${copy.lead} ${args.otp}`,
    bodyHtml: [codeBlock(args.otp), codeFootnote(`${copy.where} It expires in ${expiry}.`, IGNORE)].join("\n"),
    text: [copy.lead, args.otp, `${copy.where} It expires in ${expiry}. ${IGNORE}`].join("\n\n"),
  };
}

export function verifyEmailEmail(args: { url: string }): AuthEmailParts {
  const expiry = humanDuration(VERIFY_EMAIL_TTL_SECONDS);
  const ignore = "If you didn't create a DALI OS account, you can ignore this email.";
  return {
    subject: "Verify your email for DALI OS",
    headline: "Verify your email",
    preheader: `Confirm your email address. Expires in ${expiry}.`,
    cta: { href: args.url, label: "Verify email address" },
    bodyHtml: [
      `<p style="margin:0 0 16px;">Confirm your email address to finish setting up your DALI OS account.</p>`,
      mutedNote(`This link expires in ${expiry}. ${ignore}`),
    ].join("\n"),
    text: [
      "Confirm your email address to finish setting up your DALI OS account.",
      args.url,
      `This link expires in ${expiry}. ${ignore}`,
    ].join("\n\n"),
  };
}

export function bookingCodeEmail(args: { code: string; hostName: string; holdSeconds: number }): AuthEmailParts {
  const expiry = humanDuration(args.holdSeconds);
  const lead = `Your DALI booking code for time with ${args.hostName} is:`;
  const ignore = "If you didn't ask to book a time, you can ignore this email.";
  return {
    subject: "Your DALI booking code",
    headline: "Your booking code",
    preheader: `${lead} ${args.code}`,
    bodyHtml: [
      `<p style="margin:0 0 12px;">${escapeAttr(`For your time with ${args.hostName}.`)}</p>`,
      codeBlock(args.code),
      codeFootnote(`Enter it on the booking page to confirm your time. Your time is held for ${expiry}.`, ignore),
    ].join("\n"),
    text: [
      lead,
      args.code,
      `Enter it on the booking page to confirm your time. Your time is held for ${expiry}. ${ignore}`,
    ].join("\n\n"),
  };
}
