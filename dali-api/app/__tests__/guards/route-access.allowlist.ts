/**
 * Route handlers that are open on purpose. Keys are `<route file under app/>#<loader|action>`.
 * Every group says why it is safe, so a reviewer can check the reason against the code.
 * `route-access.test.ts` fails when an entry here stops being needed.
 */
export type AllowedGroup = { reason: string; handlers: string[] };

/** Reachable with no session at all. */
export const PUBLIC_HANDLERS: AllowedGroup[] = [
  {
    reason:
      "Public booking pages. A guest books, verifies and manages a meeting without an account, and each manage link carries its own token.",
    handlers: [
      "booking/routes/api.book.$handle.$slug.resend.ts#action",
      "booking/routes/api.book.$handle.$slug.slots.ts#loader",
      "booking/routes/api.book.$handle.$slug.verify.ts#action",
      "booking/routes/api.book.$handle.ts#loader",
      "booking/routes/api.book.manage.$token.slots.ts#loader",
      "booking/routes/api.book.manage.$token.ts#action",
      "booking/routes/api.book.manage.$token.ts#loader",
      "booking/routes/book.$handle.$slug.$image.ts#loader",
      "booking/routes/book.$handle.tsx#loader",
      "booking/routes/book.manage.$token.tsx#loader",
    ],
  },
  {
    reason: "Partner invite link. The invite token in the URL is the credential.",
    handlers: ["partners/routes/partner.invite.$token.tsx#action", "partners/routes/partner.invite.$token.tsx#loader"],
  },
  {
    reason: "Room display activation. The one-time setup code in the body is the credential.",
    handlers: ["rooms/routes/api.room-display.activate.ts#action"],
  },
  {
    reason: "BetterAuth's own endpoints. BetterAuth checks each call itself.",
    handlers: ["routes/api.auth.$.ts#action", "routes/api.auth.$.ts#loader"],
  },
  {
    reason: "Sign-in, sign-up and device pairing. These run before a session exists and check their own codes and tokens.",
    handlers: [
      "partners/routes/partner.login.tsx#loader",
      "routes/auth.handoff.ts#loader",
      "routes/auth.pair.poll.ts#action",
      "routes/auth.pair.start.ts#action",
      "routes/link.tsx#action",
      "routes/logout.tsx#action",
      "routes/logout.tsx#loader",
      "routes/signup.tsx#action",
      "routes/signup.tsx#loader",
    ],
  },
  {
    reason: "Local development sign-in. Answers 404 unless dev login is switched on.",
    handlers: ["routes/dev-login-as.ts#loader", "routes/dev-login.ts#loader"],
  },
  {
    reason: "OAuth server endpoints. Clients present their own client id, codes and tokens.",
    handlers: [
      "routes/oauth.register.ts#action",
      "routes/oauth.register.ts#loader",
      "routes/oauth.revoke.ts#action",
      "routes/oauth.revoke.ts#loader",
      "routes/oauth.token.ts#action",
      "routes/oauth.token.ts#loader",
    ],
  },
  {
    reason: "Discovery documents and app metadata. They hold no member data.",
    handlers: [
      "routes/api.desktop.version.ts#loader",
      "routes/well-known.apple-app-site-association.ts#loader",
      "routes/well-known.oauth-authorization-server.ts#loader",
      "routes/well-known.oauth-protected-resource.ts#loader",
    ],
  },
  {
    reason: "Wrong-method stubs. They only answer 405.",
    handlers: ["routes/api.v1.events.ts#action", "routes/api.v1.tools.$name.ts#loader", "routes/api.v1.tools.ts#action"],
  },
  {
    reason: "Published documents and their link preview images. Serves only a page its owner shared with anyone on the web.",
    handlers: ["routes/documents.$pageId.preview-image.ts#loader", "routes/documents.$pageId.public.tsx#loader"],
  },
  {
    reason: "Link preview image for an education offering. Serves only published offerings, which dali.website already lists, with their cover photo.",
    handlers: ["education/routes/education.$offeringId.preview-image.ts#loader"],
  },
  {
    reason: "Old addresses. Redirects to the new address and reads nothing.",
    handlers: [
      "education/routes/education.$offeringId.hub.tsx#loader",
      "education/routes/education.manage.$offeringId.tsx#loader",
      "routes/legacy-redirect.ts#loader",
      "routes/portal.education.$offeringId.hub.tsx#loader",
    ],
  },
  {
    reason: "Apple Wallet web service calls that Apple sends without a token.",
    handlers: ["wallet/routes/api.wallet.apple.v1.device-serials.ts#loader"],
  },
];

/** Needs a session, and any account is meant to get in, including one made at the sign-up page. */
export const ANY_ACCOUNT_HANDLERS: AllowedGroup[] = [
  {
    reason: "A mentorship pairing's goals, 1:1 time and notepad. The pair is looked up by the signed-in user's id, so only its mentor and mentee get in.",
    handlers: ["mentorship/routes/api.mentorship.pairs.$id.details.ts#action"],
  },
  {
    reason:
      "A learner's own journey lab site. The page is looked up by the signed-in user's id, so anyone else's link is a 404, and it is served sandboxed. Portal students have labs too, so it can't require lab membership.",
    handlers: ["journeys/routes/lab-site.$siteId.ts#loader"],
  },
  {
    reason: "Applicant portal. Built for accounts that are not lab members.",
    handlers: [
      "routes/applicant-layout.tsx#loader",
      "routes/portal.application.tsx#action",
      "routes/portal.application.tsx#loader",
      "routes/portal.apply.tsx#action",
      "routes/portal.apply.tsx#loader",
      "routes/portal.education.$offeringId.apply.tsx#action",
      "routes/portal.hiring.tsx#action",
      "routes/portal.hiring.tsx#loader",
      "routes/portal.settings.tsx#action",
      "routes/portal.settings.tsx#loader",
    ],
  },
  {
    reason:
      "Applicant self-service on their own records. Each handler loads the record by the signed-in user's id and refuses anyone else's: portal search reads only the caller's applications and the courses they're enrolled in, and a feedback request is only accepted on the caller's own rejected role.",
    handlers: [
      "hiring/routes/api.domain-applications.$id.feedback-request.ts#action",
      "routes/api.portal.search.ts#loader",
    ],
  },
  {
    reason: "Course timetable search. Returns the public Dartmouth class list, the same for every account, so students can add their classes to the calendar.",
    handlers: ["calendar/routes/api.timetable.courses.ts#loader"],
  },
  {
    reason: "Ends an impersonation session. It resolves its own session so an admin can always leave one.",
    handlers: ["routes/admin.stop-impersonating.ts#action"],
  },
  {
    reason: "Desktop download page. Shows the latest version and download links only.",
    handlers: ["routes/download.tsx#loader"],
  },
];
