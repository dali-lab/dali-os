---
title: "DALI OS developers"
description: "How to work on DALI OS, and how to build scripts and bots on top of it."
questions: ["Where do I start as a new contributor?","How do I build a script or bot on DALI OS?","Do these docs describe staging or production?"]
---

DALI OS is the internal operations platform for DALI Lab. This site has two parts.

- [Contributing](/contributing/getting-started): Set up the repo, learn how the app is put together, and follow the guides for adding jobs, notifications, flags, tools, migrations and events.
- [Building on DALI OS](/building/overview): Create an API key, call the HTTP API, receive webhooks, and connect agent clients over MCP.

## Where the source of truth lives

- `CLAUDE.md` at the repo root is the rulebook: conventions, copy rules, what every change must ship with. These pages explain and extend it, and do not replace it.
- The code and its tests describe behavior. Where a page and the code disagree, the code is right and the page needs a fix.
- The [tools reference](/reference/tools) and [events reference](/reference/events) are generated from the registries in code. A test fails when they are out of date.

## Which environment

The docs describe what production runs. Production is `https://os.dali.dartmouth.edu`. Staging can be ahead of these pages for a while after a change merges.
