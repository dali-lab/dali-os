export type CoffeeChatStatus = "Pending" | "Accepted" | "Declined";
export type CoffeeChatKind = "CoffeeChat" | "ResumeReview";

export const KIND_EVENTS = {
  CoffeeChat: { invite: "coffee_chat.invite", accepted: "coffee_chat.accepted", declined: "coffee_chat.declined" },
  ResumeReview: { invite: "resume_review.invite", accepted: "resume_review.accepted", declined: "resume_review.declined" },
} as const satisfies Record<CoffeeChatKind, { invite: string; accepted: string; declined: string }>;

/** Invite event types that clear only when answered, never by opening or dismissing. */
export const ANSWER_TO_CLEAR_EVENTS: readonly string[] = Object.values(KIND_EVENTS).map((e) => e.invite);

export const DECLINE_REASON_MAX = 500;

export const KIND_NOUN: Record<CoffeeChatKind, string> = {
  CoffeeChat: "coffee chat",
  ResumeReview: "resume review",
};

export const KIND_HEADINGS: Record<CoffeeChatKind, string> = {
  CoffeeChat: "Coffee chat",
  ResumeReview: "Resume review",
};

type Invite = {
  id: string;
  kind: CoffeeChatKind;
  senderId: string;
  recipientId: string;
  status: CoffeeChatStatus;
  respondedAt: Date | null;
  declineReason?: string | null;
};

export const RESEND_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

export type RequestState =
  | { state: "open" }
  | { state: "waiting" }
  | { state: "cooldown"; opensAt: string };

/** Where the sender stands with their latest request of one kind to one person. */
export function requestStateFor(
  latest: Pick<Invite, "status" | "respondedAt"> | null,
  now: Date,
): RequestState {
  if (!latest) return { state: "open" };
  if (latest.status === "Pending") return { state: "waiting" };
  if (latest.status === "Declined") {
    if (!latest.respondedAt) return { state: "waiting" };
    const opensAt = new Date(latest.respondedAt.getTime() + RESEND_COOLDOWN_MS);
    return opensAt.getTime() > now.getTime() ? { state: "cooldown", opensAt: opensAt.toISOString() } : { state: "open" };
  }
  return { state: "open" };
}

export function blocksNewInvite(latest: Pick<Invite, "status" | "respondedAt"> | null, now: Date): boolean {
  return requestStateFor(latest, now).state !== "open";
}

export function formatRequestDate(date: Date | string): string {
  return new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}

export function cooldownCopy(kind: CoffeeChatKind, opensAt: Date | string): string {
  return `Another ${KIND_NOUN[kind]} can be requested on ${formatRequestDate(opensAt)}.`;
}

export type DeclineReasonResult = { reason: string | null } | { error: string };

export function parseDeclineReason(raw: unknown): DeclineReasonResult {
  if (raw == null) return { reason: null };
  if (typeof raw !== "string") return { error: "The reason has to be text." };
  const reason = raw.trim();
  if (reason.length > DECLINE_REASON_MAX) {
    return { error: `The reason can be up to ${DECLINE_REASON_MAX} characters.` };
  }
  return { reason: reason || null };
}

export type CoffeeChatView = {
  id: string;
  kind: CoffeeChatKind;
  role: "recipient" | "sender";
  status: CoffeeChatStatus;
  otherUserId: string;
  declineReason: string | null;
};

/** What one viewer may see of an invite; null if it isn't theirs. */
export function coffeeChatViewFor(invite: Invite, viewerId: string): CoffeeChatView | null {
  const role = viewerId === invite.recipientId ? "recipient" : viewerId === invite.senderId ? "sender" : null;
  if (!role) return null;
  return {
    id: invite.id,
    kind: invite.kind,
    role,
    status: invite.status,
    otherUserId: role === "recipient" ? invite.senderId : invite.recipientId,
    declineReason: invite.declineReason ?? null,
  };
}

/** "Class of '24, Developer on Evergreen", for the line under a name. */
export function personDetail({ classYear, role }: { classYear: number | null; role: string | null }): string {
  const parts = [classYear ? `Class of '${String(classYear).slice(-2)}` : null, role].filter(Boolean);
  return parts.length ? parts.join(", ") : "DALI member";
}

/** The invite page's headline and explainer for one viewer. */
export function inviteCopy(
  view: Pick<CoffeeChatView, "role" | "kind" | "status" | "declineReason">,
  otherName: string,
): { title: string; detail: string } {
  const chat = view.kind === "CoffeeChat";
  const noun = KIND_NOUN[view.kind];
  const next = chat ? "Reach out to pick a time." : "Reach out to swap the resume.";
  if (view.role === "sender") {
    if (view.status === "Accepted") return { title: `${otherName} accepted your ${noun}`, detail: next };
    if (view.status === "Declined") {
      return {
        title: `${otherName} declined your ${noun}`,
        detail: view.declineReason ? `Reason: ${view.declineReason}` : "No reason was given.",
      };
    }
    return { title: `Waiting on ${otherName}`, detail: "They have been told about your request and can accept or decline it." };
  }
  if (view.status === "Pending") {
    return {
      title: chat ? `${otherName} wants to grab coffee with you` : `${otherName} wants you to review their resume`,
      detail: "Accepting lets them email you to set a time. A decline is shared with them, along with a reason if one is added.",
    };
  }
  if (view.status === "Accepted") {
    return { title: `${KIND_HEADINGS[view.kind]} with ${otherName}`, detail: `They have been told you accepted. ${next}` };
  }
  return { title: `You declined this ${noun}`, detail: "They were told." };
}

export type RequestHistoryEntry = {
  id: string;
  kind: CoffeeChatKind;
  direction: "sent" | "received";
  status: CoffeeChatStatus;
  createdAt: string;
  respondedAt: string | null;
  declineReason: string | null;
};

type HistoryInvite = Pick<Invite, "id" | "kind" | "senderId" | "status" | "respondedAt" | "declineReason"> & { createdAt: Date };

/** Every request between the viewer and one person, newest first. */
export function buildRequestHistory(invites: readonly HistoryInvite[], viewerId: string): RequestHistoryEntry[] {
  return [...invites]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((i) => ({
      id: i.id,
      kind: i.kind,
      direction: i.senderId === viewerId ? ("sent" as const) : ("received" as const),
      status: i.status,
      createdAt: i.createdAt.toISOString(),
      respondedAt: i.respondedAt ? i.respondedAt.toISOString() : null,
      declineReason: i.declineReason ?? null,
    }));
}

export type RequestsBetween = {
  coffeeChat: RequestState;
  resumeReview: RequestState;
  history: RequestHistoryEntry[];
};

export function historyTitle(entry: Pick<RequestHistoryEntry, "kind" | "direction">, otherFirstName: string): string {
  return entry.direction === "received"
    ? `${KIND_HEADINGS[entry.kind]} from ${otherFirstName}`
    : KIND_HEADINGS[entry.kind];
}

export function historyStatus(entry: RequestHistoryEntry): string {
  if (entry.status === "Pending") {
    return `${entry.direction === "sent" ? "Sent" : "Received"} ${formatRequestDate(entry.createdAt)}, waiting`;
  }
  const answered = formatRequestDate(entry.respondedAt ?? entry.createdAt);
  return `${entry.status} ${answered}`;
}

export function popupLine(kind: CoffeeChatKind, firstName: string): string {
  return kind === "CoffeeChat"
    ? `${firstName} would like a 20 minute call with you, sent because you're open to coffee chats.`
    : `${firstName} would like comments on a resume or portfolio, sent because you're open to resume reviews.`;
}

export const POPUP_SEEN_KEY = "dali:coffee-chat-popup-session";

/** The popup opens once per sign-in, when something is waiting. */
export function shouldShowRequestPopup({
  waiting,
  sessionKey,
  seenSessionKey,
}: {
  waiting: number;
  sessionKey: string;
  seenSessionKey: string | null;
}): boolean {
  return waiting > 0 && seenSessionKey !== sessionKey;
}
