import { describe, expect, it, vi } from "vitest";
import {
  ANSWER_TO_CLEAR_EVENTS,
  DECLINE_REASON_MAX,
  KIND_EVENTS,
  blocksNewInvite,
  buildRequestHistory,
  coffeeChatViewFor,
  cooldownCopy,
  historyStatus,
  historyTitle,
  inviteCopy,
  parseDeclineReason,
  personDetail,
  popupLine,
  requestStateFor,
  shouldShowRequestPopup,
  type CoffeeChatKind,
  type CoffeeChatStatus,
} from "../coffee-chat";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const invite = (status: CoffeeChatStatus, kind: CoffeeChatKind = "CoffeeChat") => ({
  id: "i1",
  kind,
  senderId: "sender",
  recipientId: "recipient",
  status,
  respondedAt: status === "Pending" ? null : new Date("2026-10-01T00:00:00Z"),
  declineReason: status === "Declined" ? "Traveling" : null,
});

describe("coffeeChatViewFor", () => {
  it("shows the recipient the sender in every status", () => {
    for (const status of ["Pending", "Accepted", "Declined"] as const) {
      expect(coffeeChatViewFor(invite(status), "recipient")).toMatchObject({ role: "recipient", otherUserId: "sender" });
    }
  });

  it("shows the sender a decline as declined, with the reason", () => {
    expect(coffeeChatViewFor(invite("Declined"), "sender")).toMatchObject({
      status: "Declined",
      otherUserId: "recipient",
      declineReason: "Traveling",
    });
  });

  it("treats a resume review the same as a coffee chat", () => {
    expect(coffeeChatViewFor(invite("Pending", "ResumeReview"), "recipient")).toMatchObject({
      kind: "ResumeReview",
      otherUserId: "sender",
    });
  });

  it("shows nothing to anyone else", () => {
    expect(coffeeChatViewFor(invite("Accepted"), "bystander")).toBeNull();
  });
});

describe("requestStateFor and blocksNewInvite", () => {
  const now = new Date("2026-10-08T00:00:00Z");
  const declinedAt = (iso: string) => ({ status: "Declined" as const, respondedAt: new Date(iso) });

  it("is waiting while pending", () => {
    expect(requestStateFor({ status: "Pending", respondedAt: null }, now)).toEqual({ state: "waiting" });
  });

  it("is a cooldown for 30 days after a decline, with the date it ends", () => {
    expect(requestStateFor(declinedAt("2026-10-01T00:00:00Z"), now)).toEqual({
      state: "cooldown",
      opensAt: "2026-10-31T00:00:00.000Z",
    });
    expect(requestStateFor(declinedAt("2026-09-01T00:00:00Z"), now)).toEqual({ state: "open" });
  });

  it("is open for a first request and after an accepted one", () => {
    expect(requestStateFor(null, now)).toEqual({ state: "open" });
    expect(requestStateFor({ status: "Accepted", respondedAt: now }, now)).toEqual({ state: "open" });
  });

  it("blocks exactly when the state is not open", () => {
    expect(blocksNewInvite({ status: "Pending", respondedAt: null }, now)).toBe(true);
    expect(blocksNewInvite(declinedAt("2026-10-01T00:00:00Z"), now)).toBe(true);
    expect(blocksNewInvite(declinedAt("2026-09-01T00:00:00Z"), now)).toBe(false);
    expect(blocksNewInvite(null, now)).toBe(false);
  });
});

describe("cooldownCopy", () => {
  it("names the kind and the date it opens again", () => {
    expect(cooldownCopy("CoffeeChat", "2027-01-02T17:00:00Z")).toBe("Another coffee chat can be requested on Jan 2.");
    expect(cooldownCopy("ResumeReview", new Date("2027-01-02T17:00:00Z"))).toBe(
      "Another resume review can be requested on Jan 2.",
    );
  });
});

describe("parseDeclineReason", () => {
  it("treats missing and blank reasons as none", () => {
    expect(parseDeclineReason(null)).toEqual({ reason: null });
    expect(parseDeclineReason(undefined)).toEqual({ reason: null });
    expect(parseDeclineReason("   ")).toEqual({ reason: null });
  });

  it("trims a reason", () => {
    expect(parseDeclineReason("  Traveling until January ")).toEqual({ reason: "Traveling until January" });
  });

  it("accepts exactly the maximum and rejects one more", () => {
    expect(parseDeclineReason("a".repeat(DECLINE_REASON_MAX))).toEqual({ reason: "a".repeat(DECLINE_REASON_MAX) });
    expect(parseDeclineReason("a".repeat(DECLINE_REASON_MAX + 1))).toEqual({
      error: "The reason can be up to 500 characters.",
    });
  });

  it("rejects a non-text value such as an uploaded file", () => {
    expect(parseDeclineReason(new Blob(["x"]))).toEqual({ error: "The reason has to be text." });
  });
});

describe("KIND_EVENTS", () => {
  it("gives each kind its own invite, accepted and declined events", () => {
    expect(KIND_EVENTS.CoffeeChat).toEqual({
      invite: "coffee_chat.invite",
      accepted: "coffee_chat.accepted",
      declined: "coffee_chat.declined",
    });
    expect(KIND_EVENTS.ResumeReview.declined).toBe("resume_review.declined");
  });

  it("lists every kind's invite as answer-to-clear", () => {
    expect([...ANSWER_TO_CLEAR_EVENTS].sort()).toEqual(["coffee_chat.invite", "resume_review.invite"]);
  });
});

describe("personDetail", () => {
  it("joins class and role", () => {
    expect(personDetail({ classYear: 2024, role: "Developer on Evergreen" })).toBe("Class of '24, Developer on Evergreen");
  });

  it("falls back when nothing is known", () => {
    expect(personDetail({ classYear: null, role: null })).toBe("DALI member");
    expect(personDetail({ classYear: 2019, role: null })).toBe("Class of '19");
  });
});

describe("inviteCopy", () => {
  const view = (
    role: "sender" | "recipient",
    status: CoffeeChatStatus,
    kind: CoffeeChatKind = "CoffeeChat",
    declineReason: string | null = null,
  ) => ({ role, status, kind, declineReason });

  it("names the sender to the pending recipient", () => {
    expect(inviteCopy(view("recipient", "Pending"), "Grace Hopper").title).toBe("Grace Hopper wants to grab coffee with you");
    expect(inviteCopy(view("recipient", "Pending", "ResumeReview"), "Grace Hopper").title).toBe(
      "Grace Hopper wants you to review their resume",
    );
  });

  it("tells the sender about an accept and a decline", () => {
    expect(inviteCopy(view("sender", "Accepted"), "Priya Raman").title).toBe("Priya Raman accepted your coffee chat");
    expect(inviteCopy(view("sender", "Declined", "ResumeReview", "Too busy"), "Priya Raman")).toEqual({
      title: "Priya Raman declined your resume review",
      detail: "Reason: Too busy",
    });
    expect(inviteCopy(view("sender", "Declined"), "Priya Raman").detail).toBe("No reason was given.");
  });

  it("says nothing about anonymity", () => {
    for (const role of ["sender", "recipient"] as const) {
      for (const status of ["Pending", "Accepted", "Declined"] as const) {
        const { title, detail } = inviteCopy(view(role, status), "Grace Hopper");
        expect(`${title} ${detail}`.toLowerCase()).not.toContain("anonymous");
        expect(`${title} ${detail}`).not.toContain("only if you accept");
      }
    }
  });
});

describe("request history", () => {
  const row = (
    id: string,
    over: Partial<Omit<Parameters<typeof buildRequestHistory>[0][number], "createdAt">> & { createdAt: string },
  ) => ({
    id,
    kind: "CoffeeChat" as CoffeeChatKind,
    senderId: "viewer",
    status: "Pending" as CoffeeChatStatus,
    respondedAt: null,
    declineReason: null,
    ...over,
    createdAt: new Date(over.createdAt),
  });

  it("lists newest first and marks the direction for the viewer", () => {
    const history = buildRequestHistory(
      [
        row("old", { createdAt: "2026-10-01T15:00:00Z", status: "Accepted", respondedAt: new Date("2026-10-12T15:00:00Z") }),
        row("new", { createdAt: "2026-12-06T15:00:00Z", senderId: "grace" }),
      ],
      "viewer",
    );
    expect(history.map((h) => [h.id, h.direction])).toEqual([
      ["new", "received"],
      ["old", "sent"],
    ]);
  });

  it("returns nothing when there are no requests", () => {
    expect(buildRequestHistory([], "viewer")).toEqual([]);
  });

  it("words each status with its date", () => {
    const [waiting, accepted, declined] = buildRequestHistory(
      [
        row("w", { createdAt: "2026-12-06T15:00:00Z" }),
        row("a", { createdAt: "2026-10-01T15:00:00Z", status: "Accepted", respondedAt: new Date("2026-10-12T15:00:00Z") }),
        row("d", {
          createdAt: "2026-11-30T15:00:00Z",
          status: "Declined",
          respondedAt: new Date("2026-12-03T15:00:00Z"),
          declineReason: "Traveling until January",
        }),
      ],
      "viewer",
    ).sort((x, y) => "wad".indexOf(x.id) - "wad".indexOf(y.id));
    expect(historyStatus(waiting)).toBe("Sent Dec 6, waiting");
    expect(historyStatus(accepted)).toBe("Accepted Oct 12");
    expect(historyStatus(declined)).toBe("Declined Dec 3");
    expect(declined.declineReason).toBe("Traveling until January");
  });

  it("words a received waiting request from the sender's point of view", () => {
    const [entry] = buildRequestHistory([row("r", { createdAt: "2026-12-06T15:00:00Z", senderId: "grace" })], "viewer");
    expect(historyStatus(entry)).toBe("Received Dec 6, waiting");
    expect(historyTitle(entry, "Grace")).toBe("Coffee chat from Grace");
    expect(historyTitle({ kind: "ResumeReview", direction: "sent" }, "Grace")).toBe("Resume review");
  });
});

describe("popupLine", () => {
  it("gives each kind its reason line", () => {
    expect(popupLine("CoffeeChat", "Grace")).toBe(
      "Grace would like a 20 minute call with you, sent because you're open to coffee chats.",
    );
    expect(popupLine("ResumeReview", "Grace")).toBe(
      "Grace would like comments on a resume or portfolio, sent because you're open to resume reviews.",
    );
  });
});

describe("shouldShowRequestPopup", () => {
  it("shows when something waits and this sign-in has not seen it", () => {
    expect(shouldShowRequestPopup({ waiting: 2, sessionKey: "s1", seenSessionKey: null })).toBe(true);
    expect(shouldShowRequestPopup({ waiting: 1, sessionKey: "s2", seenSessionKey: "s1" })).toBe(true);
  });

  it("stays closed once shown in this sign-in, or when nothing waits", () => {
    expect(shouldShowRequestPopup({ waiting: 2, sessionKey: "s1", seenSessionKey: "s1" })).toBe(false);
    expect(shouldShowRequestPopup({ waiting: 0, sessionKey: "s1", seenSessionKey: null })).toBe(false);
  });
});
