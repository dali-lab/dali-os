---
title: "HTTP API"
description: "Call DALI OS tools and read events over plain HTTP with an API key."
questions: ["How do I authenticate to the HTTP API?","What do the error responses mean?","What are the HTTP API rate limits?"]
---

`/api/v1` is a small HTTP surface over the same tools MCP serves. Send JSON, get JSON. Both this API and `/mcp` end in the same dispatcher, so role checks and audit are identical.

## Authentication

```text
Authorization: Bearer dali_pat_...
```

Use a personal key (`dali_pat_`) or a service account key (`dali_sak_`). Anything else answers `401`. See [API keys](/building/api-keys).

There is no CORS. Keys are for servers, and a browser cross-origin request is refused. Server callers send no `Origin` header and pass.

## Routes

| Route | Does |
| --- | --- |
| `GET /api/v1/tools` | Lists the tools this key can call, with description, input schema and annotations. |
| `POST /api/v1/tools/:name` | Runs one tool. The body is the tool's input as JSON. |
| `GET /api/v1/events` | Reads the [event cursor](/building/events). |

Other routes under `/api/v1/public/*` belong to the [public API](/building/public-api) and take a different kind of key.

### List tools

```bash
curl "$DALI/api/v1/tools" -H "Authorization: Bearer $DALI_KEY"
```

```json
{
  "tools": [
    {
      "name": "list_my_tasks",
      "description": "...",
      "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false },
      "annotations": { "readOnlyHint": true }
    }
  ]
}
```

The list is filtered by scope, by the key rules and by feature flags. A write tool carries `readOnlyHint: false`, plus `destructiveHint` and `openWorldHint`.

### Call a tool

```bash
curl -X POST "$DALI/api/v1/tools/manage_task" \
  -H "Authorization: Bearer $DALI_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "action": "set_status", "taskId": "tsk_123", "status": "Done" }'
```

```json
{ "result": { "...": "whatever the tool returns" } }
```

The input schema for every tool is in the [tools reference](/reference/tools).

### Empty body

An empty body means `{}`, so a tool with no inputs can be called with a bare `POST`. A body that is not a JSON object answers `400`.

## Errors

Every error uses one shape, with a real HTTP status:

```json
{ "error": { "code": "invalid_request", "message": "Invalid params: limit: expected integer, got string" } }
```

| Status | `code` | Meaning |
| --- | --- | --- |
| 400 | `invalid_request` | Input failed validation, or the tool rejected it. |
| 401 | `unauthorized` | No key, an unknown key, an expired or revoked key, or a key that is not valid for this route. The response has `WWW-Authenticate: Bearer realm="dali-os-api"`. |
| 403 | `forbidden` | The key lacks the scope, or the owner lacks the role. |
| 404 | `not_found` | Unknown tool, or a tool this key cannot call. |
| 405 | `method_not_allowed` | Wrong method. The `Allow` header names the right one. |
| 409 | `conflict` | The change conflicts with the current state. |
| 413 | `payload_too_large` | The body is over 13 MB. |
| 429 | `rate_limited` | Too many calls. Wait for `Retry-After`. |
| 500 | `internal_error` | Anything else. The message is generic, `Tool execution failed`. |

A tool that fails with another 4xx status is reported as `400`.

## Rate limits

- 120 tool calls a minute for each key. The limit is kept in memory on each machine, so treat it as approximate.
- Failed key checks are counted per IP address. After 30 failures in 10 minutes, that address gets `429` with `Retry-After: 600` for any key.

## Limits

- Request bodies are capped at 13 MB.
- Tool inputs are validated against the schema before the tool runs. Unknown properties are rejected for tools that set `additionalProperties: false`.

## MCP and the API are the same tools

`POST /api/v1/tools/:name` and an MCP `tools/call` run the same code. Use MCP when an agent client is on the other end and needs a consent screen and tool discovery. Use the HTTP API for scripts. See [MCP](/building/mcp).
