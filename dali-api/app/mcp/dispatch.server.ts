import { validateInput, type JsonSchema } from "~/lib/mcp-input";
import { logMcpToolCall, type McpToolOrigin, type ToolPrincipal } from "./audit.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import { getUserRoles } from "~/lib/roles";
import { TOOL_AUDIENCE, audienceAllows, keyAllowsTool } from "./tool-policy";
import {
  findRegistryTool,
  mapToolError,
  registryToolDefs,
  type McpCtx,
  type McpToolDef,
} from "./registry";

export type { ToolPrincipal };

export function principalRateKey(principal: ToolPrincipal): string {
  return `${principal.kind}:${principal.id}`;
}

export type ToolCaller = McpCtx & {
  origin: McpToolOrigin;
  clientId: string;
  clientName: string;
  principal: ToolPrincipal;
};

export type DispatchResult =
  | { ok: true; payload: unknown }
  | { ok: false; code: number; status: number; message: string };

const principalAllows = (name: string, principal: ToolPrincipal): boolean =>
  principal.kind !== "apiKey" || keyAllowsTool(name, principal.servicePolicy);

const asPrincipal = <T>(principal: ToolPrincipal, fn: () => Promise<T>): Promise<T> =>
  principal.kind === "apiKey" ? runWithoutElevatedRoles(fn) : fn();

export const visibleToolDefs = (caller: ToolCaller): Promise<McpToolDef[]> =>
  asPrincipal(caller.principal, () => computeVisibleToolDefs(caller));

async function computeVisibleToolDefs(caller: ToolCaller): Promise<McpToolDef[]> {
  const roles = await getUserRoles(caller.user.id, caller.request);
  const inScope = registryToolDefs().filter(
    (d) =>
      caller.scopes.includes(d.requiredScope) &&
      audienceAllows(d.name, roles) &&
      principalAllows(d.name, caller.principal),
  );
  const flagFor = (d: McpToolDef) => findRegistryTool(d.name)?.featureFlag;
  const flags = [...new Set(inScope.map(flagFor).filter((f) => f !== undefined))];
  if (flags.length === 0) return inScope;
  const enabled = new Map(
    await Promise.all(
      flags.map(
        async (f) => [f, await isFeatureEnabled(f, caller.user.id, roles, caller.request)] as const,
      ),
    ),
  );
  return inScope.filter((d) => {
    const flag = flagFor(d);
    return flag === undefined || enabled.get(flag) === true;
  });
}

export const dispatchTool = (name: string | undefined, rawArgs: unknown, caller: ToolCaller): Promise<DispatchResult> =>
  asPrincipal(caller.principal, () => runTool(name, rawArgs, caller));

async function runTool(name: string | undefined, rawArgs: unknown, caller: ToolCaller): Promise<DispatchResult> {
  const unknown = { ok: false, code: -32601, status: 404, message: `Unknown tool: ${name}` } as const;
  const tool = name ? findRegistryTool(name) : undefined;
  if (!tool || !principalAllows(tool.def.name, caller.principal)) return unknown;

  const { user, scopes, request, origin, clientId, clientName, principal } = caller;
  const audience = TOOL_AUDIENCE[tool.def.name];
  const roles = tool.featureFlag || audience ? await getUserRoles(user.id, request) : null;
  if (tool.featureFlag && roles && !(await isFeatureEnabled(tool.featureFlag, user.id, roles, request))) return unknown;
  const audit = {
    auth: { user, origin, clientId, clientName, principal },
    toolName: tool.def.name,
    scope: tool.def.requiredScope,
    request,
  };
  if (audience && roles && !audienceAllows(tool.def.name, roles)) {
    await logMcpToolCall({ ...audit, errorCode: -32003 });
    return { ok: false, code: -32003, status: 403, message: `Only ${audience === "admin" ? "Admin" : "Core"} can use this tool` };
  }
  if (!scopes.includes(tool.def.requiredScope)) {
    await logMcpToolCall({ ...audit, errorCode: -32002 });
    return { ok: false, code: -32002, status: 403, message: `Missing required scope: ${tool.def.requiredScope}` };
  }
  const validated = validateInput(rawArgs, tool.def.inputSchema as JsonSchema);
  if (!validated.ok) {
    await logMcpToolCall({ ...audit, errorCode: -32602 });
    return { ok: false, code: -32602, status: 400, message: `Invalid params: ${validated.error}` };
  }
  const args = validated.value as Record<string, unknown>;
  try {
    const payload = await tool.run({ user, scopes, request }, args);
    await logMcpToolCall({ ...audit, args });
    return { ok: true, payload };
  } catch (err) {
    const mapped = mapToolError(err);
    await logMcpToolCall({ ...audit, args, errorCode: mapped?.code ?? -32000 });
    if (mapped) return { ok: false, ...mapped };
    return {
      ok: false,
      code: -32000,
      status: 500,
      message: err instanceof Error ? err.message : "Tool execution failed",
    };
  }
}
