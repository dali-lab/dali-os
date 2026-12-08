import { describe, expect, it, vi } from "vitest";

const withEventsTx = vi.hoisted(() => vi.fn((tx: unknown, fn: (t: unknown) => unknown) => fn(tx ?? "opened")));
vi.mock("~/lib/events/emit.server", () => ({ withEventsTx }));

import { withPartnerTx } from "~/partners/lib/partner-tx.server";

describe("withPartnerTx", () => {
  it("treats a client without $connect as the caller's transaction", async () => {
    const tx = {};
    await withPartnerTx(tx as never, async (t) => expect(t).toBe(tx));
    expect(withEventsTx).toHaveBeenLastCalledWith(tx, expect.any(Function));
  });

  it("opens a transaction when handed the global client", async () => {
    const globalClient = { $connect: vi.fn() };
    await withPartnerTx(globalClient as never, async (t) => expect(t).toBe("opened"));
    expect(withEventsTx).toHaveBeenLastCalledWith(undefined, expect.any(Function));
  });
});
