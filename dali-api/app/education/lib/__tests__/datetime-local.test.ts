import { describe, it, expect } from "vitest";
import { toDatetimeLocal } from "../datetime-local";
import { APPLICATION_TZ, zonedDateTimeLocalToUtc } from "~/lib/timezone";

describe("toDatetimeLocal", () => {
  it("renders an instant as lab wall time", () => {
    expect(toDatetimeLocal(new Date("2026-01-05T14:00:00Z"))).toBe("2026-01-05T09:00");
    expect(toDatetimeLocal(new Date("2026-07-05T14:00:00Z"))).toBe("2026-07-05T10:00");
  });

  it("renders wall time in the viewer's zone when given one", () => {
    const at = new Date("2026-01-05T14:00:00Z");
    expect(toDatetimeLocal(at, "America/Los_Angeles")).toBe("2026-01-05T06:00");
    expect(toDatetimeLocal(at, "Asia/Tokyo")).toBe("2026-01-05T23:00");
  });

  it("round-trips through the server parser", () => {
    const at = new Date("2026-11-01T05:30:00Z");
    expect(zonedDateTimeLocalToUtc(toDatetimeLocal(at), APPLICATION_TZ)).toEqual(at);
  });

  it("returns an empty string for missing or invalid values", () => {
    expect(toDatetimeLocal(null)).toBe("");
    expect(toDatetimeLocal(undefined)).toBe("");
    expect(toDatetimeLocal("not a date")).toBe("");
  });
});
