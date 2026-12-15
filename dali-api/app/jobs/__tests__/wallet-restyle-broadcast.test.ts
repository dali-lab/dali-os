import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/wallet/lib/wallet-broadcast.server", () => ({ runWalletRestyleBroadcast: vi.fn() }));
vi.mock("~/wallet/lib/wallet-google.server", () => ({ walletGoogleConfigured: vi.fn() }));
vi.mock("~/wallet/lib/wallet-apple.server", () => ({ walletAppleConfigured: vi.fn() }));

import { runWalletRestyleBroadcastJob } from "~/jobs/wallet-restyle-broadcast.server";
import { runWalletRestyleBroadcast } from "~/wallet/lib/wallet-broadcast.server";
import { walletGoogleConfigured } from "~/wallet/lib/wallet-google.server";
import { walletAppleConfigured } from "~/wallet/lib/wallet-apple.server";

const broadcast = runWalletRestyleBroadcast as unknown as ReturnType<typeof vi.fn>;
const gConf = walletGoogleConfigured as unknown as ReturnType<typeof vi.fn>;
const aConf = walletAppleConfigured as unknown as ReturnType<typeof vi.fn>;

const ctx = { now: new Date("2026-09-28T00:00:00Z"), lastSuccessAt: null, settings: {} };

beforeEach(() => {
  vi.clearAllMocks();
  gConf.mockReturnValue(true);
  aConf.mockReturnValue(true);
});

describe("runWalletRestyleBroadcastJob", () => {
  it("fails the run when neither platform is configured", async () => {
    gConf.mockReturnValue(false);
    aConf.mockReturnValue(false);
    await expect(runWalletRestyleBroadcastJob(ctx as never)).rejects.toThrow("Neither Google Wallet nor Apple Wallet is configured");
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("runs the broadcast and counts only passes actually patched or pushed", async () => {
    broadcast.mockResolvedValue({
      google: { configured: true, total: 5, patched: 4, skipped: 0, failed: 1, errors: ["google object o5: 500 boom"] },
      apple: { configured: true, users: 3, sent: 3, gone: 1, failures: [] },
    });
    const r = await runWalletRestyleBroadcastJob(ctx as never);
    expect(broadcast).toHaveBeenCalledWith(true);
    expect(r).toEqual({
      items: 7,
      failed: 1,
      errors: ["google object o5: 500 boom"],
      note: "google 4/5 patched, apple 3 devices re-pushed for 3 members, 1 gone",
    });
  });

  it("counts Apple push failures as failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    broadcast.mockResolvedValue({
      google: { configured: false, total: 0, patched: 0, skipped: 0, failed: 0, errors: [] },
      apple: {
        configured: true,
        users: 2,
        sent: 1,
        gone: 0,
        failures: [{ label: "registration r2", error: new Error("APNs answered 403") }],
      },
    });
    const r = await runWalletRestyleBroadcastJob(ctx as never);
    expect(r).toEqual({
      items: 1,
      failed: 1,
      errors: ["registration r2: APNs answered 403"],
      note: "apple 1 device re-pushed for 2 members, 0 gone",
    });
  });

  it("reports nothing pushed when every push fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    broadcast.mockResolvedValue({
      google: { configured: true, total: 1, patched: 0, skipped: 0, failed: 1, errors: ["google object o1: 401"] },
      apple: { configured: true, users: 1, sent: 0, gone: 0, failures: [{ label: "APNs session for registration r1", error: new Error("ECONNREFUSED") }] },
    });
    expect(await runWalletRestyleBroadcastJob(ctx as never)).toMatchObject({ items: 0, failed: 2 });
  });
});
