import { describe, expect, it } from "vitest";
import {
  defaultIntentFilter,
  intentAnswer,
  isIntentFilter,
  matchesIntentFilter,
} from "~/projects/lib/bid-intent";

describe("intent answers", () => {
  it("reads Returning as yes, Unsure as unsure, no row as none, and every other status as no", () => {
    expect(intentAnswer("Returning")).toBe("yes");
    expect(intentAnswer("Unsure")).toBe("unsure");
    expect(intentAnswer(null)).toBe("none");
    expect(intentAnswer(undefined)).toBe("none");
    for (const s of ["Off", "Graduating", "Leave"] as const) expect(intentAnswer(s)).toBe("no");
  });

  it("matches a group exactly, and everyone for 'all'", () => {
    expect(matchesIntentFilter("yes", "yes")).toBe(true);
    expect(matchesIntentFilter("unsure", "yes")).toBe(false);
    expect(matchesIntentFilter("none", "none")).toBe(true);
    expect(matchesIntentFilter("no", "all")).toBe(true);
  });

  it("starts on 'said yes' only once anyone answered intent", () => {
    expect(defaultIntentFilter(true)).toBe("yes");
    expect(defaultIntentFilter(false)).toBe("all");
  });

  it("accepts only known groups", () => {
    expect(isIntentFilter("unsure")).toBe(true);
    expect(isIntentFilter("no")).toBe(false);
    expect(isIntentFilter(null)).toBe(false);
  });
});
