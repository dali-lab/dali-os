import { describe, expect, it } from "vitest";
import { enrolledDropLocked, firstSessionStart, waitlistAutoPromotes } from "../withdraw-rules";

describe("withdraw rules", () => {
  const now = new Date("2026-10-01T12:00:00Z");

  it("finds the earliest session whatever the order", () => {
    expect(firstSessionStart([{ datetime: "2026-10-08T12:00:00Z" }, { datetime: new Date("2026-10-02T12:00:00Z") }])).toEqual(
      new Date("2026-10-02T12:00:00Z"),
    );
    expect(firstSessionStart([])).toBeNull();
  });

  it("locks dropping from the moment the first session starts", () => {
    expect(enrolledDropLocked(new Date("2026-10-01T12:00:01Z"), now)).toBe(false);
    expect(enrolledDropLocked(now, now)).toBe(true);
    expect(enrolledDropLocked(null, now)).toBe(false);
  });

  it("promotes from the waitlist only before registration closes", () => {
    expect(waitlistAutoPromotes(new Date("2026-10-01T12:00:01Z"), now)).toBe(true);
    expect(waitlistAutoPromotes(now, now)).toBe(false);
  });
});
