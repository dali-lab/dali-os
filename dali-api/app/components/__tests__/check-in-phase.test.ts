import { describe, expect, it } from "vitest";
import { checkInOpensLine, checkInPhase } from "~/components/check-in-phase";

const window = { startIso: "2026-12-18T15:00:00.000Z", endIso: "2026-12-18T16:00:00.000Z" };
const at = (iso: string) => new Date(iso).getTime();

describe("checkInPhase", () => {
  it("opens 15 minutes before the start and closes 15 minutes after the end", () => {
    expect(checkInPhase(window, at("2026-12-18T14:44:59.000Z"))).toBe("before");
    expect(checkInPhase(window, at("2026-12-18T14:45:00.000Z"))).toBe("open");
    expect(checkInPhase(window, at("2026-12-18T16:15:00.000Z"))).toBe("open");
    expect(checkInPhase(window, at("2026-12-18T16:15:01.000Z"))).toBe("closed");
  });

  it("is open when the caller has no window", () => {
    expect(checkInPhase(null, 0)).toBe("open");
  });

  it("says when check-in opens, with the day when it isn't today", () => {
    expect(checkInOpensLine(window, at("2026-12-18T13:00:00.000Z"))).toBe("Check-in opens 9:45 AM");
    expect(checkInOpensLine(window, at("2026-12-17T13:00:00.000Z"))).toBe("Check-in opens Dec 18, 9:45 AM");
  });
});
