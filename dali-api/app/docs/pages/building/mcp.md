---
title: "MCP and OAuth"
description: "Connect an agent client such as Claude to DALI OS with OAuth."
questions: ["How do I connect an agent client over MCP?","Which scopes does an MCP client get?","Should I use MCP or the HTTP API?"]
---

`/mcp` is the MCP server: JSON-RPC 2.0 over HTTP, serving the same tool registry as the [HTTP API](/building/http-api). It is for agent clients, and it uses OAuth with a browser consent screen. API keys do not work on `/mcp`.

## Connecting a client

Point the client at:

```text
https://os.dali.dartmouth.edu/mcp
```

A client that supports MCP OAuth discovers everything else from the metadata documents and registers itself.

| Document or endpoint | Path |
| --- | --- |
| Authorization server metadata | `/.well-known/oauth-authorization-server` |
| Protected resource metadata | `/.well-known/oauth-protected-resource` |
| Dynamic client registration | `/oauth/register` |
| Authorization | `/oauth/authorize` |
| Token | `/oauth/token` |
| Revocation | `/oauth/revoke` |

The flow is the authorization code grant with PKCE (`S256`). Clients are public, so the token endpoint takes no client secret (`token_endpoint_auth_methods_supported` is `none`). Authorization responses include the `iss` parameter (RFC 9207).

## Scopes

`mcp:read`, `mcp:write` and `mcp:admin`. The consent screen shows what the client asks for. `mcp:admin` is granted only to Core and Admin members, and every admin tool checks the role again when called. See [Scopes and roles](/building/scopes-and-roles).

An OAuth access token works on `/mcp` only. Every other route, the sign-in endpoints and the live editing socket answer it as signed out.

## Limits

- 120 calls a minute for each OAuth grant.
- Authorization is limited to 10 requests a minute per IP address, and registration to 5 an hour.

## Revoking access

The `/oauth/revoke` endpoint revokes a token. An off-boarded member's grants stop working.

## What an MCP client sees

`tools/list` returns the tools the member can call: filtered by scope, by audience (Core or Admin), and by feature flags. Each tool carries annotations: `readOnlyHint`, and for writes `destructiveHint` and `openWorldHint`. The server also offers resources (the signed-in member, active announcements, pending forms, project boards and backlogs) and prompts for standups, retros, sprint planning, meeting prep, weekly digests and project status.

## MCP or the HTTP API

| | MCP with OAuth | HTTP API with a key |
| --- | --- | --- |
| For | Agent clients that act for a person | Scripts, bots and services |
| Sign-in | Browser consent screen | A key made in Settings |
| Reaches Core and Admin tools | Yes, for Core and Admin members | Never |
| Reaches mail, signing, expenses | Yes, when the member can | Never |
| Format | JSON-RPC envelopes | Plain JSON |

Core and Admin automation uses OAuth through an agent client, not a key.
