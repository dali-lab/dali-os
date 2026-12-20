import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { action as approve } from "~/routes/auth.pair.approve";
import { loader as linkLoader } from "~/routes/link";

const m = prisma as unknown as { devicePairing: Record<string, ReturnType<typeof vi.fn>> };

const pendingRow = (deviceLabel: string) => ({
  status: "Pending",
  deviceLabel,
  expiresAt: new Date(Date.now() + 60_000),
});

const approveRequest = () =>
  new Request("http://localhost/auth/pair/approve", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ intent: "approve", userCode: "ABCD2345" }).toString(),
  });

beforeEach(() => {
  vi.clearAllMocks();
  m.devicePairing = { findUnique: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", email: "ada@example.edu" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(false);
});

describe("pairing approval for non-members", () => {
  it("refuses to pair the mobile app and cancels the request", async () => {
    m.devicePairing.findUnique.mockResolvedValue(pendingRow("DALI OS Mobile (iOS)"));
    const res = (await approve({ request: approveRequest() } as never)) as Response;
    expect(res.headers.get("Location")).toContain("result=members-only");
    expect(m.devicePairing.updateMany).toHaveBeenCalledTimes(1);
    expect(m.devicePairing.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "Cancelled" } }),
    );
  });

  it("still lets a non-member pair the desktop app", async () => {
    m.devicePairing.findUnique.mockResolvedValue(pendingRow("Ada's MacBook"));
    const res = (await approve({ request: approveRequest() } as never)) as Response;
    expect(res.headers.get("Location")).toContain("result=approved");
  });

  it("lets a lab member pair the mobile app", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(true);
    m.devicePairing.findUnique.mockResolvedValue(pendingRow("DALI OS Mobile (Android)"));
    const res = (await approve({ request: approveRequest() } as never)) as Response;
    expect(res.headers.get("Location")).toContain("result=approved");
  });

  it("shows the members-only page instead of the approve button", async () => {
    m.devicePairing.findUnique.mockResolvedValue(pendingRow("DALI OS Mobile (iOS)"));
    const out = await linkLoader({ request: new Request("http://localhost/link?code=ABCD-2345") } as never);
    expect(out).toEqual({ view: "members_only" });
    expect(await linkLoader({ request: new Request("http://localhost/link?result=members-only") } as never)).toEqual({
      view: "members_only",
    });
  });

  it("offers approval of the mobile app to a lab member", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(true);
    m.devicePairing.findUnique.mockResolvedValue(pendingRow("DALI OS Mobile (iOS)"));
    const out = (await linkLoader({ request: new Request("http://localhost/link?code=ABCD-2345") } as never)) as {
      view: string;
    };
    expect(out.view).toBe("pending_authenticated");
  });
});
