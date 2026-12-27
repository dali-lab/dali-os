import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
const keys = vi.hoisted(() => ({ createApiKey: vi.fn(), revokeApiKey: vi.fn() }));
vi.mock("~/lib/api-keys.server", () => ({ ...keys, KEY_EXPIRY_CHOICES: ["30d", "90d", "term"] }));
const hooks = vi.hoisted(() => ({ createWebhook: vi.fn() }));
vi.mock("~/lib/webhooks/subscriptions.server", () => hooks);

import { errorResponse, runDeveloperIntent } from "~/lib/developer-intents.server";
import { BadRequestError, ConflictError } from "~/lib/http-error";

const request = new Request("http://localhost/settings/developer", { method: "POST" });
const owner = { kind: "user", userId: "u1" } as const;

function run(fields: Record<string, string | string[]>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const item of Array.isArray(v) ? v : [v]) form.append(k, item);
  return runDeveloperIntent({ form, owner, actorUserId: "u1", request });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("create-key", () => {
  it("creates a read key by default and returns the raw key once", async () => {
    keys.createApiKey.mockResolvedValue({ key: { name: "Standup bot" }, raw: "dali_pat_abc" });
    const result = await run({ intent: "create-key", name: "Standup bot", expiry: "90d" });
    expect(keys.createApiKey).toHaveBeenCalledWith({
      owner,
      createdById: "u1",
      name: "Standup bot",
      access: "read",
      expiry: "90d",
      request,
    });
    expect(result).toEqual({ createdKey: { name: "Standup bot", raw: "dali_pat_abc" } });
  });

  it("passes write access only when asked for", async () => {
    keys.createApiKey.mockResolvedValue({ key: { name: "k" }, raw: "r" });
    await run({ intent: "create-key", name: "k", access: "write", expiry: "term" });
    expect(keys.createApiKey).toHaveBeenCalledWith(expect.objectContaining({ access: "write", expiry: "term" }));
    await run({ intent: "create-key", name: "k", access: "admin", expiry: "30d" });
    expect(keys.createApiKey).toHaveBeenLastCalledWith(expect.objectContaining({ access: "read" }));
  });

  it("rejects a missing or unknown expiry without creating anything", async () => {
    await expect(run({ intent: "create-key", name: "k" })).rejects.toThrow("Choose when the key expires.");
    await expect(run({ intent: "create-key", name: "k", expiry: "forever" })).rejects.toBeInstanceOf(BadRequestError);
    expect(keys.createApiKey).not.toHaveBeenCalled();
  });
});

describe("revoke-key", () => {
  it("revokes the named key as the actor", async () => {
    expect(await run({ intent: "revoke-key", keyId: "k1" })).toEqual({ revoked: true });
    expect(keys.revokeApiKey).toHaveBeenCalledWith({ keyId: "k1", actorUserId: "u1", request });
  });

  it("needs a key id", async () => {
    await expect(run({ intent: "revoke-key" })).rejects.toBeInstanceOf(BadRequestError);
    expect(keys.revokeApiKey).not.toHaveBeenCalled();
  });
});

describe("create-webhook", () => {
  it("passes the picked events and returns the secret once", async () => {
    hooks.createWebhook.mockResolvedValue({ webhook: { id: "w1", name: "Board" }, secret: "whsec_x" });
    const result = await run({
      intent: "create-webhook",
      name: "Board",
      url: "https://hooks.example.dev/x",
      eventTypes: ["task.status.changed", "task.created"],
    });
    expect(hooks.createWebhook).toHaveBeenCalledWith({
      owner,
      actorUserId: "u1",
      name: "Board",
      url: "https://hooks.example.dev/x",
      eventTypes: ["task.status.changed", "task.created"],
      request,
    });
    expect(result).toEqual({ createdWebhook: { id: "w1", name: "Board", secret: "whsec_x" } });
  });
});

describe("unknown intents and errors", () => {
  it("refuses an unknown intent", async () => {
    await expect(run({ intent: "drop-everything" })).rejects.toThrow("Unknown action.");
  });

  it("maps an http error to its status and message", async () => {
    const response = errorResponse(new ConflictError("At most 10 keys can be active at once. Revoke one first."));
    expect(response.init?.status).toBe(409);
    expect(response.data).toEqual({ error: "At most 10 keys can be active at once. Revoke one first." });
  });

  it("rethrows anything that is not an http error", () => {
    expect(() => errorResponse(new Error("boom"))).toThrow("boom");
  });
});
