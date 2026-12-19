import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/ai-quota.server", () => ({
  claimAiQuota: vi.fn(),
  aiQuotaResponse: vi.fn(() => Response.json({ error: "quota" }, { status: 429 })),
}));
vi.mock("~/lib/ai-usage.server", () => ({ recordTokenUsage: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isLabMember: vi.fn() }));
const ai = vi.hoisted(() => ({ streamText: vi.fn() }));
vi.mock("ai", async (orig) => ({ ...(await orig<typeof import("ai")>()), streamText: ai.streamText }));

import { aiDocumentFormats } from "@blocknote/xl-ai/server";
import { requireAuth } from "~/lib/auth";
import { claimAiQuota } from "~/lib/ai-quota.server";
import { recordTokenUsage } from "~/lib/ai-usage.server";
import { AI_MODELS } from "~/lib/ai.server";
import { isLabMember } from "~/lib/roles";
import { _resetForTests as resetRateLimits } from "~/lib/rate-limit";
import { action, BODY_MAX_CHARS, MESSAGES_MAX, validToolDefinitions } from "../api.ai.doc.blocknote";

const TOOLS = {
  applyDocumentOperations: { description: "Edit blocks", inputSchema: { type: "object" }, outputSchema: { type: "object" } },
};
const MESSAGE = {
  id: "m1",
  role: "user",
  parts: [{ type: "text", text: "Improve writing" }],
  metadata: { documentState: { selection: false, blocks: [{ cursor: true }], isEmptyDocument: false } },
};
const streamResponse = new Response("data: {}\n\n", { headers: { "Content-Type": "text/event-stream" } });

function post(body: unknown, init: { method?: string; raw?: string } = {}) {
  const request = new Request("http://localhost/api/ai/doc/blocknote", {
    method: init.method ?? "POST",
    headers: { "Content-Type": "application/json" },
    ...(init.method === "GET" ? {} : { body: init.raw ?? JSON.stringify(body) }),
  });
  return action({ request, params: {}, context: {} } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetRateLimits();
  process.env.ANTHROPIC_API_KEY = "sk-test";
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isLabMember).mockResolvedValue(true);
  vi.mocked(claimAiQuota).mockResolvedValue({ ok: true, day: "2026-12-18" } as never);
  ai.streamText.mockReturnValue({ toUIMessageStreamResponse: vi.fn(() => streamResponse) });
});

afterEach(() => {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.DARTMOUTH_CHAT_API_KEY;
});

describe("gates", () => {
  it("refuses a signed-out caller", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    expect((await post({})).status).toBe(401);
    expect(ai.streamText).not.toHaveBeenCalled();
  });

  it("refuses an account that isn't a lab member, without claiming quota", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    expect((await post({ messages: [MESSAGE], toolDefinitions: TOOLS })).status).toBe(403);
    expect(claimAiQuota).not.toHaveBeenCalled();
    expect(ai.streamText).not.toHaveBeenCalled();
  });

  it("refuses anything but POST", async () => {
    expect((await post(undefined, { method: "GET" })).status).toBe(405);
  });

  it("says AI is off when no provider key is set, without claiming quota", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const res = await post({ messages: [MESSAGE], toolDefinitions: TOOLS });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ aiEnabled: false });
    expect(claimAiQuota).not.toHaveBeenCalled();
  });

  it("limits bursts per user", async () => {
    for (let i = 0; i < 10; i++) await post({ messages: [MESSAGE], toolDefinitions: TOOLS });
    expect((await post({ messages: [MESSAGE], toolDefinitions: TOOLS })).status).toBe(429);
  });

  it("stops at the daily quota", async () => {
    vi.mocked(claimAiQuota).mockResolvedValue({ ok: false } as never);
    expect((await post({ messages: [MESSAGE], toolDefinitions: TOOLS })).status).toBe(429);
    expect(ai.streamText).not.toHaveBeenCalled();
  });
});

describe("validation", () => {
  it.each([
    ["bad JSON", { raw: "{nope" }],
    ["no messages", { body: { toolDefinitions: TOOLS } }],
    ["empty messages", { body: { messages: [], toolDefinitions: TOOLS } }],
    ["too many messages", { body: { messages: Array(MESSAGES_MAX + 1).fill(MESSAGE), toolDefinitions: TOOLS } }],
    ["no tools", { body: { messages: [MESSAGE] } }],
    ["a tool without a schema", { body: { messages: [MESSAGE], toolDefinitions: { x: {} } } }],
    ["a malformed message", { body: { messages: [{ role: "user" }], toolDefinitions: TOOLS } }],
  ] as [string, { body?: unknown; raw?: string }][])("rejects %s with 400 and claims no quota", async (_, { body, raw }) => {
    const res = await post(body, { raw });
    expect(res.status).toBe(400);
    expect(claimAiQuota).not.toHaveBeenCalled();
  });

  it("rejects a body over the size cap with 413", async () => {
    const res = await post(undefined, { raw: "x".repeat(BODY_MAX_CHARS + 1) });
    expect(res.status).toBe(413);
    expect(claimAiQuota).not.toHaveBeenCalled();
  });

  it("caps the number of tools", () => {
    expect(validToolDefinitions(TOOLS)).toBe(true);
    expect(validToolDefinitions(Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`t${i}`, TOOLS.applyDocumentOperations])))).toBe(false);
    expect(validToolDefinitions([])).toBe(false);
  });
});

describe("streaming", () => {
  it("streams the doc model with BlockNote's prompt, the client's tools and the document state", async () => {
    const res = await post({ messages: [MESSAGE], toolDefinitions: TOOLS });
    expect(res).toBe(streamResponse);
    const args = ai.streamText.mock.calls[0]![0];
    expect(args.model.modelId).toBe(AI_MODELS.anthropic.sonnet);
    expect(args.system).toBe(aiDocumentFormats.html.systemPrompt);
    expect(args.toolChoice).toBe("required");
    expect(Object.keys(args.tools)).toEqual(["applyDocumentOperations"]);
    expect(args.maxOutputTokens).toBe(8192);
    const text = JSON.stringify(args.messages);
    expect(text).toContain("Improve writing");
    expect(text).toContain("latest state of the document");
  });

  it("records token usage for the day the quota was claimed", async () => {
    await post({ messages: [MESSAGE], toolDefinitions: TOOLS });
    await ai.streamText.mock.calls[0]![0].onFinish({ totalUsage: { inputTokens: 120, outputTokens: 40 } });
    expect(recordTokenUsage).toHaveBeenCalledWith("u1", "2026-12-18", 120, 40);
    await ai.streamText.mock.calls[0]![0].onFinish({ totalUsage: {} });
    expect(recordTokenUsage).toHaveBeenLastCalledWith("u1", "2026-12-18", 0, 0);
  });

  it("hides provider errors from the client", async () => {
    await post({ messages: [MESSAGE], toolDefinitions: TOOLS });
    const { toUIMessageStreamResponse } = ai.streamText.mock.results[0]!.value;
    const onError = toUIMessageStreamResponse.mock.calls[0][0].onError;
    expect(onError(new Error("secret upstream detail"))).toBe("AI request failed");
  });
});
