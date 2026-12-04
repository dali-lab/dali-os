import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));

import { DELIVERY_CONCURRENCY, DISABLE_AFTER_FAILURES, RETRY_DELAYS_MS, nextAttemptDelay, signatureHeader } from "../deliver.server";

describe("signatureHeader", () => {
  it("is t=<unix>,v1=<hex hmac of t.body>", () => {
    const header = signatureHeader("whsec_abc", '{"a":1}', 1_767_000_000_999);
    expect(header).toBe(`t=1767000000,v1=${createHmac("sha256", "whsec_abc").update('1767000000.{"a":1}').digest("hex")}`);
    expect(header).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
  });

  it("changes with the secret and the body", () => {
    const base = signatureHeader("s1", "{}", 1000);
    expect(signatureHeader("s2", "{}", 1000)).not.toBe(base);
    expect(signatureHeader("s1", "{ }", 1000)).not.toBe(base);
  });
});

describe("retry schedule", () => {
  it("waits 1 minute, 5 minutes, 30 minutes, 2 hours and 8 hours, then gives up", () => {
    expect([1, 2, 3, 4, 5].map(nextAttemptDelay)).toEqual([60_000, 300_000, 1_800_000, 7_200_000, 28_800_000]);
    expect(nextAttemptDelay(6)).toBeNull();
    expect(RETRY_DELAYS_MS).toHaveLength(5);
  });

  it("keeps the documented limits", () => {
    expect(DISABLE_AFTER_FAILURES).toBe(20);
    expect(DELIVERY_CONCURRENCY).toBe(8);
  });
});
