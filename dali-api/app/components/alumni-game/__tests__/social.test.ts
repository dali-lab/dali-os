import { describe, expect, it } from "vitest";
import {
  BOARD_PER_AUTHOR,
  GESTURES,
  NOTE_MAX,
  actionLabel,
  actionsFor,
  boardKeyFor,
  boardSpot,
  gesture,
  isNoteColor,
  isSticker,
  noteText,
  parseEmote,
  receivedLine,
  type SocialTarget,
} from "../social";

const tim: SocialTarget = { kind: "npc", id: "tim", name: "Tim" };
const ada: SocialTarget = { kind: "player", id: "u2", name: "Ada" };
const me: SocialTarget = { kind: "self", id: "u1", name: "Noor" };
const labels = (t: SocialTarget) => actionsFor(t).map((a) => actionLabel(a, t));

describe("boardKeyFor", () => {
  it("keys an alum's board by their id, yours by your id, and a character's by npc:id", () => {
    expect(boardKeyFor(ada, "u1")).toBe("u2");
    expect(boardKeyFor(me, "u1")).toBe("u1");
    expect(boardKeyFor(tim, "u1")).toBe("npc:tim");
  });
});

describe("actionsFor", () => {
  it("offers talking, friendly gestures and their board for the lab characters", () => {
    expect(labels(tim)).toEqual(["Talk", "Shake hands", "High five", "Hug", "Leave a note"]);
  });

  it("offers every gesture, the board and following for another alum", () => {
    expect(labels(ada)).toEqual(["Talk", "Shake hands", "High five", "Hug", "Dance", "Leave a note", "Follow"]);
  });

  it("offers your own board and solo gestures when you click yourself", () => {
    expect(labels(me)).toEqual(["My board", "Dance"]);
  });
});

describe("gestures", () => {
  it("gives every gesture replies for Tim and Lorie", () => {
    expect(GESTURES.every((g) => g.npcReplies.length > 0)).toBe(true);
  });

  it("only walks up to the other person for gestures done together", () => {
    expect(GESTURES.filter((g) => g.together).map((g) => g.key)).toEqual(["handshake", "highfive", "hug"]);
  });

  it("tells the other person who did it, with a fallback name", () => {
    expect(receivedLine(gesture("hug")!, "Ada")).toBe("Ada hugged you");
    expect(receivedLine(gesture("dance")!, "")).toBe("Someone is dancing with you");
  });
});

describe("parseEmote", () => {
  it("keeps a valid gesture, with or without a target", () => {
    expect(parseEmote({ id: "a", kind: "dance" })).toEqual({ id: "a", kind: "dance" });
    expect(parseEmote({ id: "a", kind: "hug", target: "u2", extra: 1 })).toEqual({ id: "a", kind: "hug", target: "u2" });
  });

  it("drops unknown kinds, bad ids and bad targets", () => {
    for (const bad of [null, "dance", { id: "a", kind: "wave" }, { id: 1, kind: "dance" }, { id: "a", kind: "dance", target: "" }]) {
      expect(parseEmote(bad)).toBeNull();
    }
  });
});

describe("board input", () => {
  it("tidies note text and enforces its length", () => {
    expect(noteText("  hi   there \n friend ")).toBe("hi there friend");
    expect(noteText("   ")).toBeNull();
    expect(noteText("x".repeat(NOTE_MAX))).toHaveLength(NOTE_MAX);
    expect(noteText("x".repeat(NOTE_MAX + 1))).toBeNull();
    expect(noteText(5)).toBeNull();
  });

  it("keeps board positions on the board", () => {
    expect(boardSpot(0.5)).toBe(0.5);
    expect(boardSpot(-3)).toBe(0.05);
    expect(boardSpot(2)).toBe(0.95);
    expect(boardSpot(Number.NaN)).toBeNull();
    expect(boardSpot("0.5")).toBeNull();
  });

  it("knows its stickers and note colors", () => {
    expect(isSticker("heart")).toBe(true);
    expect(isSticker("skull")).toBe(false);
    expect(isNoteColor("mint")).toBe(true);
    expect(isNoteColor("red")).toBe(false);
    expect(BOARD_PER_AUTHOR).toBeGreaterThan(0);
  });
});
