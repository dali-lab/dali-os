// Single source of truth for merge-variable `{{token}}` handling shared by
// every template surface (hiring/education emails via app/lib/email.ts +
// app/hiring/lib/email-variables.ts, and signing documents via
// app/lib/signing-variables.ts). Stays dependency-free so both the client
// editors and the server can import it.
//
// Each surface still owns its context-specific rules (which slot fills which
// vars, the DB-backed resolvers) — this module owns the vocabulary, the
// placeholder grammar, extraction, and interpolation so those don't drift.

export type TemplateContext = "email" | "signing" | "notification" | "form";

export interface TemplateVariableDef {
  description: string;
  contexts: readonly TemplateContext[];
}

// The full vocabulary. `contexts` records where each token is offered; a token
// can belong to more than one surface if it ever needs to.
export const TEMPLATE_VARIABLES_REGISTRY = {
  // ── Email (hiring + education) ──────────────────────────────────────────
  firstName: {
    description: "The recipient's first name.",
    contexts: ["email", "notification"],
  },
  domain: {
    description: "The DALI domain the application is for (e.g. Engineering).",
    contexts: ["email"],
  },
  time: {
    description: "Interview or event start time, formatted in Eastern Time.",
    contexts: ["email"],
  },
  location: { description: "Where it happens: a room, Online, Google Meet or a phone number.", contexts: ["email"] },
  meetingUrl: { description: "The video call link. Empty for in-person interviews and bookings, and a button or line that uses it is left out.", contexts: ["email"] },
  eventTitle: { description: "The application event's title.", contexts: ["email"] },
  guestName: { description: "The person who booked, as they typed their name.", contexts: ["email"] },
  hostName: { description: "The member the booking is with.", contexts: ["email"] },
  linkTitle: { description: "The booking link's title, such as General meeting.", contexts: ["email"] },
  bookingTime: { description: "When the booking is, written out in the recipient's timezone.", contexts: ["email"] },
  previousTime: { description: "When the booking was before it moved, in the recipient's timezone.", contexts: ["email"] },
  manageUrl: { description: "The guest's private link to reschedule or cancel their booking.", contexts: ["email"] },
  bookingPageUrl: { description: "The host's booking page, where the guest can pick another time.", contexts: ["email"] },
  hostNote: { description: "The note the host left when cancelling. Empty when there isn't one.", contexts: ["email"] },
  originalCloseDate: {
    description: "The cycle's original close date (pre-extension), formatted in Eastern Time.",
    contexts: ["email"],
  },
  newCloseDate: {
    description: "The cycle's new close date (post-extension), formatted in Eastern Time.",
    contexts: ["email"],
  },
  slackUrl: {
    description: "Link to the DALI Slack workspace.",
    contexts: ["email"],
  },
  inviteLink: {
    description: "The alumnus's personal one-time sign-in link. Only offered on the alumni invite email.",
    contexts: ["email"],
  },
  initiative: {
    description: "The initiative an alum is being asked to help with. Only offered on the alumni outreach email.",
    contexts: ["email"],
  },
  role: {
    description: "The role on the initiative. Only offered on the alumni outreach email.",
    contexts: ["email"],
  },
  senderName: {
    description: "The name of the Core member sending the email. Only offered on the alumni outreach email.",
    contexts: ["email"],
  },
  loginUrl: {
    description: "Link to the DALI OS login page.",
    contexts: ["email"],
  },
  daliEmail: {
    description: "The new member's @dali.dartmouth.edu login address.",
    contexts: ["email"],
  },
  tempPassword: {
    description:
      "The account's one-time first password. A live credential: it renders only into the acceptance email and is never logged.",
    contexts: ["email"],
  },
  closeDate: {
    description: "A domain or cycle close date, formatted in Eastern Time.",
    contexts: ["email"],
  },
  applyUrl: {
    description: "Link to the cycle's apply page.",
    contexts: ["email"],
  },
  // Not {{term}}: that is the cycle's own term on forms, and a hire can start
  // in a later term than the one the hiring runs in.
  startTerm: {
    description: "The term the hire starts in, e.g. 27W: the applicant's pick, or the cycle's term.",
    contexts: ["email"],
  },
  respondBy: {
    description:
      "The cycle's respond-by date for this decision (offer or waitlist), e.g. Monday, June 8, 2026. Set on the cycle's Setup tab.",
    contexts: ["email"],
  },

  // ── Form receipts ───────────────────────────────────────────────────────
  formName: { description: "The name of the form that was submitted.", contexts: ["email"] },
  submittedAt: {
    description: "When the response was submitted, written out in Eastern Time.",
    contexts: ["email"],
  },
  answers: {
    description: "The person's answers, one \"Question: answer\" line each. Left out of the copy sent to people who aren't signed in.",
    contexts: ["email"],
  },

  // ── Notifications ───────────────────────────────────────────────────────
  // Deliberately generic and few. 24 of the 44 notify() call sites interpolate
  // some variant of "the title of the thing" — a meeting, a task, a document, a
  // course, a form, a project — so one token serves them all rather than twenty
  // near-duplicates nobody could keep straight.
  //
  // Call sites pass these ALREADY FORMATTED. Timezone is the reason: several
  // notifications render a time in the *recipient's* own zone, which the sender
  // knows and a template cannot. So the boundary is that the call site owns the
  // data and how it reads, and the template owns the words and their order.
  itemTitle: {
    description:
      "What the notification is about — the meeting, task, document, course, form or project, by name.",
    contexts: ["notification"],
  },
  itemDetail: {
    description:
      "The supporting line: a comment preview, a due date, a time and place. Empty when there isn't one.",
    contexts: ["notification"],
  },
  contextName: {
    description:
      "What the item belongs to — its project, course, cycle or domain. Empty when it stands alone.",
    contexts: ["notification"],
  },
  personName: {
    description: "The person who caused the notification, when there is one.",
    contexts: ["notification"],
  },
  when: {
    description: "A date or time, already written out in the recipient's own timezone.",
    contexts: ["notification"],
  },
  statusLabel: {
    description:
      "A status, level or state, already in its display form (for example In Review, or P2).",
    contexts: ["notification"],
  },
  count: {
    description: "A number the copy refers to, such as how many comments or tasks.",
    contexts: ["notification"],
  },

  // ── Signing documents (term is shared with forms) ───────────────────────
  // One token, because it's one idea to an author: the term this thing is
  // for. A form question written "…in {{term}}?" is what lets a single
  // staffing form serve every round instead of a copy per term.
  term: {
    description:
      "The term this is for, e.g. 26F. On an agreement, the term it's issued for (for per-term agreements the term you issue it from, often an upcoming one sent before it starts, else the current term). On a form, the term of the staffing cycle the form is bound to.",
    contexts: ["signing", "form"],
  },
  upcomingTerm: {
    description: "The term after the one the agreement is issued for, e.g. 27W.",
    contexts: ["signing"],
  },
  today: { description: "The date the document is signed (Eastern Time).", contexts: ["signing"] },
  memberName: {
    description:
      "The signer's full name. On a mentee's copy of a mentor agreement this is their mentor, so the mentor's and mentee's copies name the same two people.",
    contexts: ["signing"],
  },
  supervisorName: { description: "The DALI staff supervisor's name.", contexts: ["signing"] },
  menteeName: {
    description:
      "The mentee's full name. On a mentee's copy this is the mentee; on a mentor's copy it's the mentee(s) they mentor this term, or \"your mentee\" if they have none.",
    contexts: ["signing"],
  },

  // ── Partner contracts (PartnerContract documents) ───────────────────────
  partnerName: {
    description: "The partner contact's full name — the person signing the contract.",
    contexts: ["signing"],
  },
  orgName: {
    description: "The partner organization's name, or the contact's own name for an individual partner.",
    contexts: ["signing"],
  },
  legalEntityName: {
    description: "The legal entity name on file for the deal, if different from the org's display name.",
    contexts: ["signing"],
  },
  legalEntityAddress: {
    description: "The legal entity's address on file for the deal.",
    contexts: ["signing"],
  },
  fee: {
    description: "The deal fee, formatted as dollars (e.g. $5,000).",
    contexts: ["signing"],
  },
  fundingType: {
    description: "The deal's funding type label (e.g. DALI GL, Transfer GL, DALI PTAEO, Other PTAEO).",
    contexts: ["signing"],
  },
  projectTitle: {
    description: "The partner application's title — the project this contract covers.",
    contexts: ["signing"],
  },
} as const satisfies Record<string, TemplateVariableDef>;

export type TemplateVariableName = keyof typeof TEMPLATE_VARIABLES_REGISTRY;

// The tokens one surface offers, as a type — the compile-time twin of
// variablesForContext. Derived rather than restated: the hand-written list this
// replaces had already drifted from the registry, which is how a token could be
// offered to operators in the editor and still be a type error to pass.
export type VariableInContext<C extends TemplateContext> = {
  [K in TemplateVariableName]: C extends (typeof TEMPLATE_VARIABLES_REGISTRY)[K]["contexts"][number]
    ? K
    : never;
}[TemplateVariableName];

// The one cast lives here, where the filter predicate and the type it proves sit
// side by side, so no caller has to assert the narrowing itself.
export function variablesForContext<C extends TemplateContext>(ctx: C): VariableInContext<C>[] {
  return (Object.keys(TEMPLATE_VARIABLES_REGISTRY) as TemplateVariableName[]).filter((k) =>
    (TEMPLATE_VARIABLES_REGISTRY[k].contexts as readonly TemplateContext[]).includes(ctx),
  ) as VariableInContext<C>[];
}

// The placeholder grammar every surface shares: `{{name}}` with no whitespace,
// ascii-letter-led identifier. Whitespace variants like `{{ firstName }}` are
// intentionally NOT matched — the interpolator can't substitute them either, so
// treating them as known would hide a real bug from the lint surface.
export const PLACEHOLDER_RE = /\{\{([A-Za-z][A-Za-z0-9_]*)\}\}/g;

// The literal token for a variable, for UIs that insert or display one (the
// signing editor's "+ Variable" menu, a staffing column label that defers to
// whichever cycle it's bound to). Built here so the braces live in exactly one
// place alongside the grammar that parses them.
export function placeholder(name: TemplateVariableName): string {
  return `{{${name}}}`;
}

export function extractPlaceholders(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(PLACEHOLDER_RE)) out.push(m[1]);
  return out;
}

// Replace every {{token}} present in `vars`, leaving unknown tokens as literal
// text (so a typo like {{firstname}} survives to be flagged by the lint, and
// nothing is silently blanked). Function-form replacement so $-sequences in the
// substituted values aren't treated as regex backrefs.
export function interpolateVars(text: string, vars: Record<string, string>): string {
  return text.replace(PLACEHOLDER_RE, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : whole,
  );
}

// Soft lint primitive: the tokens in `text` that aren't in `known`.
export function findUnknownPlaceholders(text: string, known: Iterable<string>): string[] {
  const knownSet = new Set(known);
  const unknown = new Set<string>();
  for (const tok of extractPlaceholders(text)) if (!knownSet.has(tok)) unknown.add(tok);
  return [...unknown];
}
