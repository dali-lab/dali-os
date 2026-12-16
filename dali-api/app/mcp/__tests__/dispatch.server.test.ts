import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  logMcpToolCall: vi.fn(),
  readRun: vi.fn(),
  writeRun: vi.fn(),
  flaggedRun: vi.fn(),
  isFeatureEnabled: vi.fn(),
  getUserRoles: vi.fn(),
}));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: h.isFeatureEnabled }));
vi.mock("~/lib/roles", () => ({ getUserRoles: h.getUserRoles }));

vi.mock("~/mcp/audit.server", () => ({ logMcpToolCall: h.logMcpToolCall }));

// Fully mocked: the real registry loads every tool module, several of which
// import the generated Prisma client (absent in CI's unit job).
vi.mock("~/mcp/registry", async () => {
  const { mapToolError } = await import("~/mcp/errors");
  const schema = {
    type: "object",
    properties: { pageId: { type: "string" } },
    required: ["pageId"],
    additionalProperties: false,
  };
  const tools: Record<string, unknown> = {
    read_page: {
      def: { name: "read_page", description: "r", requiredScope: "mcp:read", inputSchema: schema },
      run: h.readRun,
    },
    edit_content: {
      def: { name: "edit_content", description: "w", requiredScope: "mcp:write", inputSchema: schema },
      run: h.writeRun,
    },
  };
  tools.list_partner_orgs = {
    def: { name: "list_partner_orgs", description: "c", requiredScope: "mcp:read", inputSchema: schema },
    run: vi.fn(),
  };
  tools.list_waitlist = {
    def: { name: "list_waitlist", description: "w", requiredScope: "mcp:read", inputSchema: schema },
    run: vi.fn(),
  };
  tools.draft_mail = {
    def: { name: "draft_mail", description: "m", requiredScope: "mcp:write", inputSchema: schema },
    run: vi.fn(),
  };
  tools.manage_task = {
    def: { name: "manage_task", description: "t", requiredScope: "mcp:write", inputSchema: schema },
    run: vi.fn(),
  };
  tools.flagged_tool = {
    def: { name: "flagged_tool", description: "f", requiredScope: "mcp:read", inputSchema: schema },
    run: h.flaggedRun,
    featureFlag: "mcp-email",
  };
  return {
    findRegistryTool: (n: string) => tools[n],
    registryToolDefs: () => Object.values(tools).map((t) => (t as { def: object }).def),
    mapToolError,
  };
});

import { dispatchTool, visibleToolDefs, type ToolCaller } from "../dispatch.server";
import { elevatedRolesWithheld } from "~/lib/elevated-roles.server";
import { McpError, McpForbiddenError, McpNotFoundError } from "../errors";

const USER = {
  id: "u1",
  daliEmail: "ada@dali.example.edu",
  dartmouthEmail: "ada@example.edu",
  netId: "f00001",
  firstName: "Ada",
  lastName: "Lovelace",
};

const request = new Request("http://x/api/ask");

const ASK: ToolCaller = {
  user: USER,
  scopes: ["mcp:read"],
  request,
  origin: "ask",
  clientId: "ask-dali",
  clientName: "Ask DALI",
  principal: { kind: "ask", id: "u1" },
};

const MCP: ToolCaller = {
  ...ASK,
  scopes: ["mcp:read", "mcp:write"],
  origin: "mcp",
  clientId: "c1",
  clientName: "Claude Desktop",
  principal: { kind: "grant", id: "g1" },
};

const PAGE = { pageId: "pg1" };

beforeEach(() => vi.resetAllMocks());

describe("dispatchTool", () => {
  it("runs the tool with the caller's user, scopes and request and returns its payload", async () => {
    h.readRun.mockResolvedValue({ title: "Sprint 4 planning" });
    expect(await dispatchTool("read_page", PAGE, ASK)).toEqual({
      ok: true,
      payload: { title: "Sprint 4 planning" },
    });
    expect(h.readRun).toHaveBeenCalledWith({ user: USER, scopes: ["mcp:read"], request }, PAGE);
  });

  it("does not hand the tool the client or grant details", async () => {
    h.readRun.mockResolvedValue({});
    await dispatchTool("read_page", PAGE, MCP);
    expect(Object.keys(h.readRun.mock.calls[0][0]).sort()).toEqual(["request", "scopes", "user"]);
  });

  it("audits a successful call with its origin, client, grant and args", async () => {
    h.readRun.mockResolvedValue({});
    await dispatchTool("read_page", PAGE, ASK);
    expect(h.logMcpToolCall).toHaveBeenCalledTimes(1);
    expect(h.logMcpToolCall).toHaveBeenCalledWith({
      auth: { user: USER, origin: "ask", clientId: "ask-dali", clientName: "Ask DALI", principal: { kind: "ask", id: "u1" } },
      toolName: "read_page",
      scope: "mcp:read",
      request,
      args: PAGE,
    });
  });

  it("carries an MCP client's grant into the audit row", async () => {
    h.readRun.mockResolvedValue({});
    await dispatchTool("read_page", PAGE, MCP);
    expect(h.logMcpToolCall.mock.calls[0][0].auth).toEqual({
      user: USER,
      origin: "mcp",
      clientId: "c1",
      clientName: "Claude Desktop",
      principal: { kind: "grant", id: "g1" },
    });
  });

  it.each([["nope"], [undefined]])("rejects an unknown tool name %s without running or auditing", async (name) => {
    expect(await dispatchTool(name, {}, ASK)).toEqual({
      ok: false,
      code: -32601,
      status: 404,
      message: `Unknown tool: ${name}`,
    });
    expect(h.logMcpToolCall).not.toHaveBeenCalled();
  });

  it("refuses a write tool to a read-only caller, audits the denial and never runs it", async () => {
    expect(await dispatchTool("edit_content", PAGE, ASK)).toEqual({
      ok: false,
      code: -32002,
      status: 403,
      message: "Missing required scope: mcp:write",
    });
    expect(h.writeRun).not.toHaveBeenCalled();
    expect(h.logMcpToolCall).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: "edit_content", scope: "mcp:write", errorCode: -32002 }),
    );
    expect(h.logMcpToolCall.mock.calls[0][0].args).toBeUndefined();
  });

  it("allows the write tool once the caller holds the scope", async () => {
    h.writeRun.mockResolvedValue({ ok: true });
    expect(await dispatchTool("edit_content", PAGE, MCP)).toEqual({ ok: true, payload: { ok: true } });
  });

  it.each([
    ["a missing required field", {}],
    ["a wrong type", { pageId: 5 }],
    ["an unexpected field", { pageId: "pg1", extra: true }],
  ])("rejects %s before running and audits it without args", async (_label, args) => {
    const result = await dispatchTool("read_page", args, ASK);
    expect(result).toMatchObject({ ok: false, code: -32602 });
    expect(result.ok === false && result.message).toMatch(/^Invalid params: /);
    expect(h.readRun).not.toHaveBeenCalled();
    const entry = h.logMcpToolCall.mock.calls[0][0];
    expect(entry.errorCode).toBe(-32602);
    expect(entry.args).toBeUndefined();
  });

  it("validates missing arguments as an empty object", async () => {
    const schemaless = await dispatchTool("read_page", undefined, ASK);
    expect(schemaless).toMatchObject({ ok: false, code: -32602 });
    expect(schemaless.ok === false && schemaless.message).toContain("pageId");
  });

  it.each([
    ["not found", new McpNotFoundError("Page pg1 not found"), -32004, 404],
    ["forbidden", new McpForbiddenError("No access"), -32003, 403],
    ["a conflict", new McpError("Already taken", 409), -32602, 409],
  ])("maps %s tool error to its code and status and audits it", async (_label, err, code, status) => {
    h.readRun.mockRejectedValue(err);
    expect(await dispatchTool("read_page", PAGE, ASK)).toEqual({ ok: false, code, status, message: err.message });
    expect(h.logMcpToolCall).toHaveBeenCalledWith(expect.objectContaining({ args: PAGE, errorCode: code }));
  });

  it("returns -32000 with the message for an unmapped error, or a generic one for a non-error", async () => {
    h.readRun.mockRejectedValueOnce(new Error("kaput"));
    expect(await dispatchTool("read_page", PAGE, ASK)).toEqual({ ok: false, code: -32000, status: 500, message: "kaput" });
    h.readRun.mockRejectedValueOnce("thrown string");
    expect(await dispatchTool("read_page", PAGE, ASK)).toEqual({
      ok: false,
      code: -32000,
      status: 500,
      message: "Tool execution failed",
    });
    expect(h.logMcpToolCall).toHaveBeenLastCalledWith(expect.objectContaining({ errorCode: -32000 }));
  });
});

describe("feature-flagged tools", () => {
  beforeEach(() => {
    h.getUserRoles.mockResolvedValue({ isCore: true });
  });

  it("answers a flag-off tool like an unknown one and never runs it", async () => {
    h.isFeatureEnabled.mockResolvedValue(false);
    expect(await dispatchTool("flagged_tool", PAGE, MCP)).toEqual({
      ok: false,
      code: -32601,
      status: 404,
      message: "Unknown tool: flagged_tool",
    });
    expect(h.flaggedRun).not.toHaveBeenCalled();
    expect(h.isFeatureEnabled).toHaveBeenCalledWith("mcp-email", "u1", { isCore: true }, request);
  });

  it("runs a flag-on tool", async () => {
    h.isFeatureEnabled.mockResolvedValue(true);
    h.flaggedRun.mockResolvedValue({ ok: 1 });
    expect(await dispatchTool("flagged_tool", PAGE, MCP)).toEqual({ ok: true, payload: { ok: 1 } });
  });

  it("does not look up a flag for an unflagged tool", async () => {
    h.readRun.mockResolvedValue({});
    await dispatchTool("read_page", PAGE, MCP);
    expect(h.isFeatureEnabled).not.toHaveBeenCalled();
  });

  it("omits flag-off tools from the visible list and keeps scope filtering", async () => {
    h.isFeatureEnabled.mockResolvedValue(false);
    const names = (await visibleToolDefs(MCP)).map((d) => d.name);
    expect(names).toEqual(["read_page", "edit_content", "list_partner_orgs", "list_waitlist", "draft_mail", "manage_task"]);
    const readOnly = (await visibleToolDefs({ ...MCP, scopes: ["mcp:read"] })).map((d) => d.name);
    expect(readOnly).toEqual(["read_page", "list_partner_orgs", "list_waitlist"]);
  });

  it("lists a flag-on tool and evaluates each flag once", async () => {
    h.isFeatureEnabled.mockResolvedValue(true);
    const names = (await visibleToolDefs(MCP)).map((d) => d.name);
    expect(names).toContain("flagged_tool");
    expect(h.isFeatureEnabled).toHaveBeenCalledTimes(1);
  });
});

describe("role-limited tools", () => {
  it("hides a Core-only tool from a member who isn't Core", async () => {
    h.getUserRoles.mockResolvedValue({ isCore: false });
    const names = (await visibleToolDefs(MCP)).map((d) => d.name);
    expect(names).toEqual(["read_page", "edit_content", "draft_mail", "manage_task"]);
    expect(h.getUserRoles).toHaveBeenCalledWith("u1", request);
  });

  it("lists a Core-only tool for Core", async () => {
    h.getUserRoles.mockResolvedValue({ isCore: true });
    expect((await visibleToolDefs(MCP)).map((d) => d.name)).toContain("list_partner_orgs");
  });

  it("refuses a Core-only tool to a member who isn't Core without running it, and audits the denial", async () => {
    h.getUserRoles.mockResolvedValue({ isCore: false });
    const run = (await import("~/mcp/registry")).findRegistryTool("list_partner_orgs")!.run as ReturnType<typeof vi.fn>;
    expect(await dispatchTool("list_partner_orgs", PAGE, MCP)).toEqual({
      ok: false,
      code: -32003,
      status: 403,
      message: "Only Core can use this tool",
    });
    expect(run).not.toHaveBeenCalled();
    expect(h.logMcpToolCall).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: "list_partner_orgs", errorCode: -32003 }),
    );
  });

  it("refuses a Core-only tool to Ask DALI on behalf of a member who isn't Core", async () => {
    h.getUserRoles.mockResolvedValue({ isCore: false });
    expect(await dispatchTool("list_partner_orgs", PAGE, ASK)).toMatchObject({ ok: false, status: 403 });
  });

  it("runs a Core-only tool for Core", async () => {
    h.getUserRoles.mockResolvedValue({ isCore: true });
    const run = (await import("~/mcp/registry")).findRegistryTool("list_partner_orgs")!.run as ReturnType<typeof vi.fn>;
    run.mockResolvedValue({ orgs: [] });
    expect(await dispatchTool("list_partner_orgs", PAGE, MCP)).toEqual({ ok: true, payload: { orgs: [] } });
  });

  it("does not look up roles for a tool with no audience and no flag", async () => {
    h.readRun.mockResolvedValue({});
    await dispatchTool("read_page", PAGE, MCP);
    expect(h.getUserRoles).not.toHaveBeenCalled();
  });
});

const KEY: ToolCaller = {
  ...MCP,
  origin: "api",
  clientId: "api",
  clientName: "CI bot",
  principal: { kind: "apiKey", id: "k1" },
};

describe("API key principals", () => {
  beforeEach(() => {
    h.getUserRoles.mockResolvedValue({ isCore: true, isAdmin: true });
  });

  it("never lists a Core tool for a key whose owner is Core", async () => {
    const names = (await visibleToolDefs(KEY)).map((d) => d.name);
    expect(names).not.toContain("list_partner_orgs");
    expect((await visibleToolDefs(MCP)).map((d) => d.name)).toContain("list_partner_orgs");
  });

  it("never lists a tool a key can't reach", async () => {
    expect((await visibleToolDefs(KEY)).map((d) => d.name)).not.toContain("draft_mail");
  });

  it("answers a Core or excluded tool like an unknown one and never runs or audits it", async () => {
    for (const name of ["list_partner_orgs", "draft_mail"]) {
      expect(await dispatchTool(name, PAGE, KEY)).toEqual({
        ok: false,
        code: -32601,
        status: 404,
        message: `Unknown tool: ${name}`,
      });
    }
    expect(h.logMcpToolCall).not.toHaveBeenCalled();
  });

  it("runs an ordinary member tool and audits it with the key id", async () => {
    h.readRun.mockResolvedValue({ ok: 1 });
    expect(await dispatchTool("read_page", PAGE, KEY)).toEqual({ ok: true, payload: { ok: 1 } });
    expect(h.logMcpToolCall.mock.calls[0][0].auth).toMatchObject({ origin: "api", principal: { kind: "apiKey", id: "k1" } });
  });

  it("answers list_waitlist and list_infrastructure like unknown tools for a Core owner's key", async () => {
    expect(await dispatchTool("list_waitlist", PAGE, KEY)).toMatchObject({ ok: false, status: 404 });
    expect((await visibleToolDefs(KEY)).map((d) => d.name)).not.toContain("list_waitlist");
  });

  it("runs the tool, and the tool list, as a plain member so Core branches stay shut", async () => {
    const seen: boolean[] = [];
    h.readRun.mockImplementation(async () => (seen.push(elevatedRolesWithheld()), {}));
    h.getUserRoles.mockImplementation(async () => (seen.push(elevatedRolesWithheld()), { isCore: true }));
    await dispatchTool("read_page", PAGE, KEY);
    await visibleToolDefs(KEY);
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.every(Boolean)).toBe(true);
  });

  it("leaves Ask DALI and OAuth callers with their full roles", async () => {
    const seen: boolean[] = [];
    h.readRun.mockImplementation(async () => (seen.push(elevatedRolesWithheld()), {}));
    await dispatchTool("read_page", PAGE, ASK);
    await dispatchTool("read_page", PAGE, MCP);
    expect(seen).toEqual([false, false]);
  });

  it("limits a service account key to its policy's allowlist", async () => {
    const member = { ...KEY, principal: { kind: "apiKey" as const, id: "k2", servicePolicy: "member_read" as const } };
    const project = { ...KEY, principal: { kind: "apiKey" as const, id: "k3", servicePolicy: "project" as const } };
    const publicSite = { ...KEY, principal: { kind: "apiKey" as const, id: "k4", servicePolicy: "public_site" as const } };
    expect((await visibleToolDefs(member)).map((d) => d.name)).toEqual(["read_page"]);
    expect((await visibleToolDefs(project)).map((d) => d.name)).toEqual(["read_page", "manage_task"]);
    expect(await visibleToolDefs(publicSite)).toEqual([]);
    expect(await dispatchTool("manage_task", PAGE, member)).toMatchObject({ ok: false, status: 404 });
    expect(await dispatchTool("read_page", PAGE, publicSite)).toMatchObject({ ok: false, status: 404 });
  });
});

describe("Ask DALI and MCP see what the member sees", () => {
  it("lists the same tools for the same user and scopes", async () => {
    h.getUserRoles.mockResolvedValue({ isCore: true });
    h.isFeatureEnabled.mockResolvedValue(true);
    expect((await visibleToolDefs({ ...ASK, scopes: ["mcp:read", "mcp:write"] })).map((d) => d.name)).toEqual(
      (await visibleToolDefs(MCP)).map((d) => d.name),
    );
  });
});
