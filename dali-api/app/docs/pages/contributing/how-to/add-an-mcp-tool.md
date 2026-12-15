---
title: "Add an MCP tool"
description: "Add a tool that MCP clients and the HTTP API both serve."
questions: ["How do I add an MCP tool?","How do I restrict a tool to Core or Admin?","How do I rename a tool?"]
---

A tool added here is available over MCP, over `POST /api/v1/tools/<name>` and in Ask DALI, subject to the rules below.

## Steps

1. Write the tool in `app/mcp/tools/` as an `McpTool`: a `def` (name, description, JSON input schema, `requiredScope`) and a `run(ctx, args)` handler.
2. Spread its array into `REGISTRY_TOOLS` in `app/mcp/registry.ts`. That is the only list the route dispatches from.
3. Update `app/mcp/tool-policy.ts` if the tool needs it (below).
4. Regenerate the reference: `npm run docs:reference`.

```ts
export const LIST_EVENTS_TOOL = {
  name: "list_events",
  description: "Page through events, oldest first. ...",
  inputSchema: {
    type: "object" as const,
    properties: { after: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 500 } },
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};
```

## Scopes and errors

- Reads use `mcp:read`. Writes use `mcp:write`. Core and Admin tools use `mcp:admin` where the existing tools do.
- Input is validated against the schema before `run` is called. The validator supports `type`, `properties`, `required`, `items`, `enum`, bounds, lengths and `additionalProperties`, and ignores anything else. Faceted `manage_*` tools use `requireForAction` for fields that depend on `action`.
- Throw `McpError`, `McpNotFoundError`, `McpForbiddenError` or `McpInvalidError`, or anything with a numeric `status`. The dispatcher maps it to a JSON-RPC code for MCP and to an HTTP status for the API.

## Access

Tools enforce the same role checks as the web routes. Reuse `app/mcp/tools/access.ts` and `app/lib/roles`. A tool never trusts the scope alone.

## Tool policy

Everything below is in `app/mcp/tool-policy.ts`.

| Set | Add the tool when |
| --- | --- |
| `TOOL_AUDIENCE` | Only Core or Admin can use it. `tools/list` hides it from other members, a call from them is refused before the tool runs, and API keys never reach it. |
| `ADDITIVE_TOOLS` | A write only adds records. Every other write is marked destructive. |
| `OPEN_WORLD_TOOLS` | It emails, notifies, invites or reaches an outside system. |
| `KEY_EXCLUDED_TOOLS` | It must never run with an API key: mail, signing, money, personal notes. |
| `SERVICE_POLICY_TOOLS` | A service account policy should be able to call it. Each policy has an explicit allowlist. |

## Names and the changelog

Tool names are a contract for MCP clients and for API key holders. Renaming or merging a tool is allowed outright, because clients refetch `tools/list`, and there are no aliases. A new tool, or a change to what a tool does, gets a line in the [changelog](/changelog) under the current month, as Added or Changed.

## Tests

Test access checks, validation and rejection paths, what gets written, and the edge cases. Tool-policy tests pin which tools keys can and cannot reach.
