---
title: "Add a help article"
description: "Write or update the help article for a feature."
---

Help articles are Markdown files in `app/help/articles/`. They are served at `/help/articles/<slug>` and read by Ask DALI and MCP clients through the `read_help` tool. The full format and writing rules are in `app/help/README.md`.

A pull request that changes what members can do, or where they do it, updates the matching article.

## Header

```text
---
title: Booking rooms
summary: Find a free room, book it, and change or cancel a booking.
audience: [core, admin]
flag: ask-dali
paths: [/rooms, /rooms/:id]
keywords: [room, booking, reserve]
---
```

- `title` and `summary` are required. The summary is one sentence and is what Ask uses to pick articles.
- `audience` limits who sees the article. Leave it out for every lab member.
- `flag` hides the article from anyone the flag is off for.
- `paths` lists the app paths the article covers, as they appear in `app/routes.ts`.

A test fails when a header names an audience, flag or path that does not exist.

## Writing

- Write for a member using the platform. Say what they can do and where, not how it was built.
- Plain language, sentence case, second person, no em dashes, no marketing.
- Name buttons and tabs exactly as the interface shows them, in bold.
- Describe only what the code does today. Leave out anything behind a flag unless the article has that `flag`.
- Use placeholder names such as Ada and `ada@example.edu`, never real people.
