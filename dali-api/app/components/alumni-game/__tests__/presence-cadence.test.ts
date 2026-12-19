import { describe, expect, it } from "vitest";
import {
  ACTIVE_WINDOW_MS,
  HEARTBEAT_ACTIVE_MS,
  HEARTBEAT_HIDDEN_MS,
  HEARTBEAT_QUIET_MS,
  heartbeatDelay,
  remotesChanged,
  samePosition,
} from "../presence-cadence";

describe("heartbeatDelay", () => {
  it("beats every 600 ms within 5 seconds of activity", () => {
    expect(heartbeatDelay({ now: 10_000, lastActivityAt: 10_000 - ACTIVE_WINDOW_MS + 1, hidden: false })).toBe(HEARTBEAT_ACTIVE_MS);
  });

  it("slows to 1.5 seconds once the room has been still for 5 seconds", () => {
    expect(heartbeatDelay({ now: 10_000, lastActivityAt: 10_000 - ACTIVE_WINDOW_MS, hidden: false })).toBe(HEARTBEAT_QUIET_MS);
  });

  it("checks in every 5 seconds while the tab is hidden, inside the 10 second presence TTL", () => {
    expect(heartbeatDelay({ now: 10_000, lastActivityAt: 10_000, hidden: true })).toBe(HEARTBEAT_HIDDEN_MS);
    expect(HEARTBEAT_HIDDEN_MS).toBeLessThan(10_000);
  });
});

describe("samePosition", () => {
  it("compares position, seat and pod", () => {
    const at = { x: 1, y: 2, sitting: "down", pod: "pod-appa" };
    expect(samePosition(at, { ...at })).toBe(true);
    expect(samePosition(at, { ...at, x: 3 })).toBe(false);
    expect(samePosition(at, { ...at, sitting: undefined })).toBe(false);
    expect(samePosition(at, { ...at, pod: undefined })).toBe(false);
    expect(samePosition(null, at)).toBe(false);
  });
});

describe("remotesChanged", () => {
  const grace = { id: "u2", x: 0, y: 0 };

  it("is quiet when everyone is where they were", () => {
    expect(remotesChanged([grace], [{ ...grace }])).toBe(false);
    expect(remotesChanged(null, [])).toBe(false);
  });

  it("notices moves, arrivals, departures and new gestures", () => {
    expect(remotesChanged([grace], [{ ...grace, x: 5 }])).toBe(true);
    expect(remotesChanged([grace], [grace, { id: "u3", x: 0, y: 0 }])).toBe(true);
    expect(remotesChanged([grace], [])).toBe(true);
    expect(remotesChanged([grace], [{ id: "u3", x: 0, y: 0 }])).toBe(true);
    expect(remotesChanged([grace], [{ ...grace, emote: { id: "e1" } }])).toBe(true);
    expect(remotesChanged(null, [grace])).toBe(true);
  });
});
