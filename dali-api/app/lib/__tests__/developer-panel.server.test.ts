import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
const keys = vi.hoisted(() => ({ listApiKeys: vi.fn() }));
vi.mock("~/lib/api-keys.server", () => ({ ...keys, MAX_KEYS_PER_OWNER: 10 }));
const roles = vi.hoisted(() => ({ currentTerm: vi.fn() }));
vi.mock("~/lib/roles", () => roles);
const hooks = vi.hoisted(() => ({ listWebhooks: vi.fn() }));
vi.mock("~/lib/webhooks/subscriptions.server", () => ({ ...hooks, MAX_WEBHOOKS_PER_OWNER: 10 }));
const secret = vi.hoisted(() => ({ configured: vi.fn() }));
vi.mock("~/lib/webhooks/secret.server", () => ({ webhookSecretBox: secret }));

import { loadDeveloperPanel } from "~/lib/developer-panel.server";

const day = 86_400_000;
const owner = { kind: "user", userId: "u1" } as const;

function key(over: Record<string, unknown>) {
  return {
    id: "k",
    name: "Key",
    prefix: "dali_pat_7Hq2",
    access: "read",
    scopes: ["mcp:read"],
    createdAt: new Date("2026-11-12T00:00:00Z"),
    expiresAt: new Date(Date.now() + 30 * day),
    lastUsedAt: null,
    lastUsedIp: "203.0.113.4",
    revokedAt: null,
    status: "active",
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  roles.currentTerm.mockResolvedValue({ endDate: new Date(Date.now() + 40 * day) });
  hooks.listWebhooks.mockResolvedValue([]);
  secret.configured.mockReturnValue(true);
});

describe("loadDeveloperPanel", () => {
  it("lists active and expired keys, hides revoked ones, and never sends hashes or IPs", async () => {
    keys.listApiKeys.mockResolvedValue([
      key({ id: "a", status: "active" }),
      key({ id: "b", status: "expired" }),
      key({ id: "c", status: "revoked", revokedAt: new Date() }),
    ]);
    const panel = await loadDeveloperPanel(owner, "u1");
    expect(panel.keys.map((k) => [k.id, k.status])).toEqual([
      ["a", "active"],
      ["b", "expired"],
    ]);
    expect(JSON.stringify(panel.keys)).not.toContain("203.0.113.4");
    expect(keys.listApiKeys).toHaveBeenCalledWith(owner);
    expect(hooks.listWebhooks).toHaveBeenCalledWith(owner, "u1");
  });

  it("sends no expiry for a key that never expires", async () => {
    keys.listApiKeys.mockResolvedValue([key({ id: "a", status: "active", expiresAt: null })]);
    expect((await loadDeveloperPanel(owner, "u1")).keys[0]!.expiresAt).toBeNull();
  });

  it("names a webhook's events by label and flags turned-off ones", async () => {
    keys.listApiKeys.mockResolvedValue([]);
    hooks.listWebhooks.mockResolvedValue([
      {
        id: "w1",
        name: "Form responses",
        url: "https://script.example.com/x",
        eventTypes: ["task.status.changed", "unknown.event"],
        createdAt: new Date(),
        disabledAt: new Date("2026-12-02T00:00:00Z"),
        disabledReason: "failures",
        consecutiveFailures: 20,
        lastDelivery: { status: "failed", at: new Date("2026-12-02T00:00:00Z") },
      },
    ]);
    const panel = await loadDeveloperPanel(owner, "u1");
    expect(panel.webhooks[0]).toMatchObject({
      eventLabels: ["Task status changed", "unknown.event"],
      disabled: true,
      disabledReason: "failures",
      consecutiveFailures: 20,
    });
  });

  it("offers an end-of-term expiry only while a term is running", async () => {
    keys.listApiKeys.mockResolvedValue([]);
    expect((await loadDeveloperPanel(owner, "u1")).termEndsAt).not.toBeNull();
    roles.currentTerm.mockResolvedValue(null);
    expect((await loadDeveloperPanel(owner, "u1")).termEndsAt).toBeNull();
    roles.currentTerm.mockResolvedValue({ endDate: new Date(Date.now() - day) });
    expect((await loadDeveloperPanel(owner, "u1")).termEndsAt).toBeNull();
  });

  it("reports whether webhooks are configured and the per-owner limits", async () => {
    keys.listApiKeys.mockResolvedValue([]);
    secret.configured.mockReturnValue(false);
    const panel = await loadDeveloperPanel(owner, "u1");
    expect(panel.webhooksConfigured).toBe(false);
    expect(panel.limits).toEqual({ keys: 10, webhooks: 10 });
  });
});
