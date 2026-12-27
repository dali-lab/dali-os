import { describe, it, expect, vi } from "vitest";
import { describeError, jobFailures } from "~/lib/job-failures.server";

describe("jobFailures", () => {
  it("counts every failure but keeps only the first five samples", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failures = jobFailures("demo");
    for (let i = 0; i < 7; i++) failures.record(`item ${i}`, new Error(`boom ${i}`));
    expect(failures.count).toBe(7);
    expect(failures.result()).toEqual({
      failed: 7,
      errors: ["item 0: boom 0", "item 1: boom 1", "item 2: boom 2", "item 3: boom 3", "item 4: boom 4"],
    });
  });

  it("logs each failure with the job and label", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new Error("nope");
    jobFailures("demo").record("user u1", err);
    expect(spy).toHaveBeenCalledWith("[jobs] demo user u1 failed:", err);
  });

  it("starts empty", () => {
    expect(jobFailures("demo").result()).toEqual({ failed: 0, errors: [] });
  });
});

describe("describeError", () => {
  it("uses the message, then the name and request details, then String()", () => {
    expect(describeError(new Error("x"))).toBe("x");
    expect(
      describeError(Object.assign(new Error(""), { name: "HttpError", status: 502, request: { method: "GET", url: "https://a" } })),
    ).toBe("HttpError 502 GET https://a");
    expect(describeError("plain")).toBe("plain");
  });
});
