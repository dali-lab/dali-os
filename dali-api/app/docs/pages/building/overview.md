---
title: "Introduction"
description: "Ways to build on DALI OS: API keys, the HTTP API, MCP, events and webhooks."
questions: ["How do I make my first API call?","What is the base URL for the API?","How stable are these APIs?"]
---

DALI OS has several doors for code that is not a person at a keyboard.

| You want to | Use |
| --- | --- |
| Run a script, a GitHub Action or a bot as yourself | A [personal API key](/building/api-keys) and the [HTTP API](/building/http-api) |
| Run something that should outlive its author, like a kiosk | A [service account](/building/service-accounts) key |
| Connect an agent such as Claude to DALI OS | [MCP with OAuth](/building/mcp) |
| Hear about changes without asking | [Webhooks](/building/webhooks), or the [event cursor](/building/events) |
| Render the public website | The [public API](/building/public-api) |

Everything here runs the same tools and the same role checks that members get in the app. A key never reaches more than its owner can.

## Base URL

```text
https://os.dali.dartmouth.edu
```

All paths in these pages are relative to it.

## A first call

Create a key in Settings, under **API keys & webhooks**. Then list your tasks:

```bash
export DALI=https://os.dali.dartmouth.edu
export DALI_KEY=dali_pat_...

curl -X POST "$DALI/api/v1/tools/list_my_tasks" \
  -H "Authorization: Bearer $DALI_KEY" \
  -H "Content-Type: application/json" \
  -d '{}'
```

The answer is `{ "result": ... }`. The [tools reference](/reference/tools) lists every tool and what it takes, and `GET /api/v1/tools` lists exactly the ones your key can call.

## What to read next

- [API keys](/building/api-keys): Types, scopes, expiry and what keys cannot reach.
- [HTTP API](/building/http-api): Routes, errors, status codes and rate limits.
- [Webhooks](/building/webhooks): Payload, signatures, retries and test events.
- [Tools reference](/reference/tools): Every tool with its inputs, generated from code.

## Stability

The tool and event routes are in development until there are outside users. New tools and events, and changes to what they do, get a line in the [changelog](/changelog). `/api/v1/public/*` is a stable contract with dali.website and only changes additively.
