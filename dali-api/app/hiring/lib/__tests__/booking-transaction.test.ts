import { beforeEach, describe, expect, it, vi } from "vitest";

const withEvents = vi.hoisted(() => vi.fn());
vi.mock("~/lib/events/emit.server", () => ({ withEvents }));

import { withBookingTransaction } from "~/hiring/lib/booking-transaction.server";

const run = () => withBookingTransaction(async () => "booked");
const conflict = { code: "P2034" };

describe("withBookingTransaction", () => {
  beforeEach(() => {
    withEvents.mockReset();
  });

  it.each([
    ["a conflict on a model query", conflict],
    ["a conflict on the raw lock query", { code: "P2010", message: "Raw query failed. Code: `40001`. Message: `could not serialize access`" }],
    ["a deadlock on the raw lock query", { code: "P2010", message: "Raw query failed. Code: `40P01`. Message: `deadlock detected`" }],
    ["a conflict found at commit", new Error("TransactionWriteConflict")],
  ])("starts over after %s", async (_name, error) => {
    withEvents.mockRejectedValueOnce(error).mockResolvedValueOnce("booked");
    await expect(run()).resolves.toBe("booked");
    expect(withEvents).toHaveBeenCalledTimes(2);
  });

  it.each([{ code: "P2002" }, { code: "P2010", message: "Raw query failed. Code: `42P01`." }, new Error("No room")])(
    "passes any other failure on at once",
    async (error) => {
      withEvents.mockRejectedValue(error);
      await expect(run()).rejects.toBe(error);
      expect(withEvents).toHaveBeenCalledTimes(1);
    },
  );

  it("gives up in the end", async () => {
    withEvents.mockRejectedValue(conflict);
    await expect(run()).rejects.toBe(conflict);
    expect(withEvents.mock.calls.length).toBeGreaterThan(5);
  });
});
