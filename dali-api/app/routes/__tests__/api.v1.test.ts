import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  authenticateApiKey: vi.fn(),
  checkRateLimit: vi.fn(),
  dispatchTool: vi.fn(),
  visibleToolDefs: vi.fn(),
  listEvents: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/api-key-auth.server", () => ({ authenticateApiKey: h.authenticateApiKey }));
vi.mock("~/lib/rate-limit", () => ({ checkRateLimit: h.checkRateLimit }));
vi.mock("~/mcp/dispatch.server", () => ({
  dispatchTool: h.dispatchTool,
  visibleToolDefs: h.visibleToolDefs,
  principalRateKey: (p: { kind: string; id: string }) => `${p.kind}:${p.id}`,
}));
vi.mock("~/lib/events/list.server", () => ({ listEvents: h.listEvents, EventsInputError: class extends Error {} }));

import { action as callTool, loader as toolLoader } from "../api.v1.tools.$name";
import { action as listAction, loader as listTools } from "../api.v1.tools";
import { elevatedRolesWithheld } from "~/lib/elevated-roles.server";
import { loader as events, action as eventsAction } from "../api.v1.events";
import { apiError } from "~/lib/api-v1.server";

const USER = { id: "u1", firstName: "Ada", lastName: "Lovelace", daliEmail: null, dartmouthEmail: null, netId: null };
const OK = {
  ok: true,
  keyId: "k1",
  keyName: "CI bot",
  scopes: ["mcp:read", "mcp:write"],
  user: USER,
  serviceAccount: null,
};

const post = (body: string | undefined, init: RequestInit = {}) =>
  new Request("http://x/api/v1/tools/read_page", {
    method: "POST",
    headers: { Authorization: "Bearer dali_pat_x", ...(init.headers ?? {}) },
    body,
    ...init,
  });

const call = (request: Request, name = "read_page") =>
  callTool({ request, params: { name } } as Parameters<typeof callTool>[0]) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  h.authenticateApiKey.mockResolvedValue(OK);
  h.checkRateLimit.mockReturnValue(null);
  h.dispatchTool.mockResolvedValue({ ok: true, payload: { title: "Hi" } });
});

describe("POST /api/v1/tools/:name", () => {
  it("runs the tool as the key's principal and wraps the payload in result", async () => {
    const res = await call(post(JSON.stringify({ pageId: "p1" })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ result: { title: "Hi" } });
    expect(h.dispatchTool).toHaveBeenCalledWith("read_page", { pageId: "p1" }, expect.objectContaining({
      user: USER,
      scopes: ["mcp:read", "mcp:write"],
      origin: "api",
      clientName: "CI bot",
      principal: { kind: "apiKey", id: "k1", servicePolicy: null },
    }));
  });

  it("passes a service account's policy to the dispatcher", async () => {
    h.authenticateApiKey.mockResolvedValue({ ...OK, serviceAccount: { id: "sa1", policy: "member_read", projectId: null } });
    await call(post("{}"));
    expect(h.dispatchTool.mock.calls[0][2].principal).toEqual({ kind: "apiKey", id: "k1", servicePolicy: "member_read" });
  });

  it("treats an empty body as {}", async () => {
    await call(post(undefined));
    expect(h.dispatchTool.mock.calls[0][1]).toEqual({});
    await call(post("   "));
    expect(h.dispatchTool.mock.calls[1][1]).toEqual({});
  });

  it("answers null for a tool that returns nothing", async () => {
    h.dispatchTool.mockResolvedValue({ ok: true, payload: undefined });
    expect(await (await call(post("{}"))).json()).toEqual({ result: null });
  });

  it.each([["[1]"], ["null"], ['"text"'], ["5"]])("rejects a body that isn't a JSON object: %s", async (body) => {
    const res = await call(post(body));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "invalid_request", message: expect.any(String) } });
    expect(h.dispatchTool).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await call(post("{nope"));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_request");
  });

  it("rejects a body over 13 MB with 413 in the error shape", async () => {
    const res = await call(post("{}", { headers: { Authorization: "Bearer dali_pat_x", "Content-Length": String(14 * 1024 * 1024) } }));
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe("payload_too_large");
    expect(h.dispatchTool).not.toHaveBeenCalled();
  });

  it("returns the key check's 401 and never dispatches", async () => {
    h.authenticateApiKey.mockResolvedValue({ ok: false, response: apiError(401, "This API key is not valid.") });
    const res = await call(post("{}"));
    expect(res.status).toBe(401);
    expect(h.dispatchTool).not.toHaveBeenCalled();
  });

  it("rate limits per key and answers 429 in the error shape with Retry-After", async () => {
    h.checkRateLimit.mockReturnValue(
      new Response(JSON.stringify({ error: "Too many requests" }), { status: 429, headers: { "Retry-After": "12" } }),
    );
    const res = await call(post("{}"));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("12");
    expect(await res.json()).toEqual({ error: { code: "rate_limited", message: "Too many requests" } });
    expect(h.checkRateLimit).toHaveBeenCalledWith(expect.any(Request), { max: 120, windowMs: 60_000 }, "apiKey:k1");
    expect(h.dispatchTool).not.toHaveBeenCalled();
  });

  it.each([
    [404, "not_found"],
    [403, "forbidden"],
    [400, "invalid_request"],
    [409, "conflict"],
  ])("passes a tool failure with status %i through as %s", async (status, code) => {
    h.dispatchTool.mockResolvedValue({ ok: false, code: -32602, status, message: "Because." });
    const res = await call(post("{}"));
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: { code, message: "Because." } });
  });

  it("hides the message of an unexpected failure", async () => {
    h.dispatchTool.mockResolvedValue({ ok: false, code: -32000, status: 500, message: "relation \"Task\" does not exist" });
    const res = await call(post("{}"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: "internal_error", message: "Tool execution failed" } });
  });

  it("answers an unknown tool with 404", async () => {
    h.dispatchTool.mockResolvedValue({ ok: false, code: -32601, status: 404, message: "Unknown tool: nope" });
    expect((await call(post("{}"), "nope")).status).toBe(404);
  });

  it("refuses other methods on the route", async () => {
    expect((await call(post("{}", { method: "PUT" }))).status).toBe(405);
    expect((await toolLoader()).status).toBe(405);
  });
});

describe("GET /api/v1/tools", () => {
  const list = (headers: HeadersInit = { Authorization: "Bearer dali_pat_x" }) =>
    listTools({ request: new Request("http://x/api/v1/tools", { headers }) } as Parameters<typeof listTools>[0]) as Promise<Response>;

  it("lists the tools visible to the key with name, description, schema and annotations", async () => {
    h.visibleToolDefs.mockResolvedValue([
      { name: "read_page", description: "Reads a page", inputSchema: { type: "object" }, requiredScope: "mcp:read" },
      { name: "edit_content", description: "Edits", inputSchema: { type: "object" }, requiredScope: "mcp:write" },
    ]);
    const res = await list();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.tools).toEqual([
      { name: "read_page", description: "Reads a page", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } },
      expect.objectContaining({ name: "edit_content", annotations: expect.objectContaining({ readOnlyHint: false }) }),
    ]);
    expect(h.visibleToolDefs).toHaveBeenCalledWith(expect.objectContaining({ origin: "api", principal: expect.objectContaining({ kind: "apiKey", id: "k1" }) }));
  });

  it("answers 401 without a valid key", async () => {
    h.authenticateApiKey.mockResolvedValue({ ok: false, response: apiError(401, "nope") });
    expect((await list({})).status).toBe(401);
    expect(h.visibleToolDefs).not.toHaveBeenCalled();
  });

  it("refuses POST", async () => {
    expect((await listAction()).status).toBe(405);
  });
});

describe("GET /api/v1/events", () => {
  const get = (query = "", policy: string | null = null) => {
    if (policy) h.authenticateApiKey.mockResolvedValue({ ...OK, serviceAccount: { id: "sa1", policy, projectId: null } });
    return events({ request: new Request(`http://x/api/v1/events${query}`, { headers: { Authorization: "Bearer dali_pat_x" } }) } as Parameters<typeof events>[0]) as Promise<Response>;
  };

  beforeEach(() => h.listEvents.mockResolvedValue({ events: [], next: "5" }));

  it("reads the cursor, types and limit as the key's owner", async () => {
    const res = await get("?after=17&types=task.status.changed,%20page.created&limit=25");
    expect(await res.json()).toEqual({ events: [], next: "5" });
    expect(h.listEvents).toHaveBeenCalledWith({
      viewer: { userId: "u1" },
      after: "17",
      types: ["task.status.changed", "page.created"],
      limit: 25,
      request: expect.any(Request),
    });
  });

  it("starts from now when after is omitted", async () => {
    await get();
    expect(h.listEvents.mock.calls[0][0]).toMatchObject({ after: undefined, types: undefined, limit: undefined });
  });

  it("reads events as a plain member even when the owner is Core", async () => {
    let withheld = false;
    h.listEvents.mockImplementation(async () => {
      withheld = elevatedRolesWithheld();
      return { events: [], next: null };
    });
    await get();
    expect(withheld).toBe(true);
  });

  it("lets member_read and project service keys read events, and refuses public_site", async () => {
    expect((await get("?after=1", "member_read")).status).toBe(200);
    expect((await get("?after=1", "project")).status).toBe(200);
    h.listEvents.mockClear();
    expect((await get("?after=1", "public_site")).status).toBe(403);
    expect(h.listEvents).not.toHaveBeenCalled();
  });

  it("answers 401 without a valid key, and refuses POST", async () => {
    h.authenticateApiKey.mockResolvedValue({ ok: false, response: apiError(401, "nope") });
    expect((await get()).status).toBe(401);
    expect((await eventsAction()).status).toBe(405);
  });
});
