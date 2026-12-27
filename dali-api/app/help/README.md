# Help articles

Each file in `articles/` is one help article, served at `/help/articles/<file name>` and read by Ask DALI through the `read_help` MCP tool. The file name is the slug: lowercase words joined by hyphens.

## Navigation

The help sidebar comes from `nav.json`. Add a new article's slug under one area (Core areas go under `core`); a test fails when an article is missing from the nav, listed twice, or listed without a file. The "Open" button at the end of an article uses the first of its `paths` that has no `:param`.

## Header

```
---
title: Booking rooms
summary: Find a free room, book it, and change or cancel a booking.
audience: [core, admin]
flag: ask-dali
paths: [/rooms, /rooms/:id]
keywords: [room, booking, reserve]
questions: ["How do I book a room?", "Can I cancel a booking?"]
---
```

- `title`: sentence case, a few words.
- `summary`: one sentence, shown in the article list and given to Ask to pick articles.
- `audience` (optional): who can see the article, any match is enough. Leave it out for an article every current member, Core and Admin can see. The alumni view sees only articles that list `alumni`, so add it for pages alumni can open; it hides the article from nobody else. `member` means current members only. `reviewer` means anyone reviewing on a hiring cycle. One of `member`, `alumni`, `mentor`, `core`, `admin`, `staff`, `domain-lead`, `instructor`, `interviewer`, `reviewer`.
- `flag` (optional): a key from `app/lib/feature-flags.ts`. The article is hidden from anyone the flag is off for.
- `paths` (optional): the app paths the article covers, exactly as they appear in `app/routes.ts` or a route module, with `:param` for ids. The page bar's **Help** button opens the article whose path best matches the page (the longest literal match; a path also covers the pages below it), and lists the other matches under **More about this page**. List a path only where the article is about that page. `page-coverage.test.ts` fails when a new page has no article.
- `keywords` (optional): other words people might search for.
- `questions`: two or three questions Ask DALI offers as starters on this article and on the pages it covers. A JSON list on one line. Phrase them the way a member would ask, and make each one answerable from the article. A test fails when an article has fewer than two or more than three.

A test fails when a header names an audience, flag or path that doesn't exist.

## Writing

- Write for a member using the platform. Say what they can do and where, not how it was built.
- Plain language, sentence case, second person. No em dashes, no marketing.
- Name buttons, tabs and menu items exactly as the UI shows them, in **bold**.
- Link to pages with their path, like `[Rooms](/calendar/rooms)`.
- Say who can do what: "Only Core can close a cycle."
- Lead with a short paragraph on what the area is for, then `##` sections named for tasks ("Book a room", "Change a booking").
- Only describe what the code does today. Leave out anything behind a flag unless the article itself has that `flag`.
- Use placeholder names (Ada, ada@example.edu), never real people.
