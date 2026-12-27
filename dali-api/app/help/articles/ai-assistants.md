---
title: Connect an AI assistant
summary: Connect Claude Code, Claude Desktop, Codex or another AI assistant to DALI OS, choose what it may do, and revoke access later.
audience: [alumni]
paths: [/settings/connections]
keywords: [mcp, claude code, claude desktop, codex, ai assistant, connect, authorize, oauth, connected apps, revoke, scopes, read, write, email, gmail, labels, drafts]
questions: ["How do I connect Claude to DALI OS?","What can a connected AI assistant do?","How do I revoke an assistant's access?"]
---

DALI OS has an MCP server, which lets an AI assistant you already use read your DALI data and, if you allow it, act for you. For example, you can ask Claude Code what is on your task list, have it draft a standup from your project board, or ask it to schedule a meeting. The assistant only ever acts as you, so it can see and do what you can and nothing more.

## Connect

Copy the command or config for your tool, then approve the connection in your browser.

**Claude Code**

```bash
claude mcp add --transport http dalios {{mcp_url}}
```

**Codex**

```bash
codex mcp add dalios {{mcp_url}}
```

**Claude Desktop**: add this entry to your config file (`claude_desktop_config.json`) and restart the app.

```json
{
  "mcpServers": {
    "dalios": {
      "transport": { "type": "http", "url": "{{mcp_url}}" }
    }
  }
}
```

**Other clients**: any client that supports MCP over Streamable HTTP can use `{{mcp_url}}` as the address. The OAuth details are at `/.well-known/oauth-authorization-server`.

After you run the command or restart the app, the assistant opens a browser window to DALI OS. Sign in if asked, read what the assistant is asking for, and approve it.

You can also reach this section from **How to connect Claude** in Settings, under **AI & connected apps**.

## What an assistant can do

When you approve, you grant one or more levels of access.

- **Read**: look at your DALI data, such as your tasks, calendar, projects, documents, notifications and profile. This includes lab history: which projects ran in a past term, who was on a team that term, and every project a member has worked on.
- **Write**: make changes on your behalf, such as creating and updating tasks, scheduling meetings, booking rooms, submitting forms or signing documents you are asked to sign.
- **Admin**: elevated lab actions, such as announcements and background jobs. Only Core and Admin can grant this, and tools still check your role every time.

Your assistant's own tool list shows what it can use, and tools only Core or Admin can use are not listed for other members. Some areas are read only by design, such as Hiring. Even with write access, an assistant can't do anything you couldn't do yourself in the app.

## Email

An assistant can work in the project and shared inboxes you can open in [Email](/email). It reads them with your own sign-in, so connect an inbox in Email first.

- With **Read**, it can list your inboxes and their labels, search threads (including by label), and read a thread with its comments and drafts. It sees attachment names and sizes, not the files.
- With **Write**, it can add or remove labels, archive a thread, mark it read or unread, leave or delete your own comments, and save drafts.

An assistant can't send email. It saves a draft, and you review it and select **Send** in Email. It never sees your personal inbox, and it can't create new labels.

## Context and prompts

Assistants can attach these as context, separate from tool calls. Some, such as Claude Desktop, let you pin them so they go with every message.

- `dali://me`: your profile and roles.
- `dali://announcements/active`: your unread lab announcements.
- `dali://forms/pending`: forms you have been asked to fill.
- `dali://projects/{projectId}/board`: a project's sprint board.
- `dali://projects/{projectId}/backlog`: a project's unscheduled tasks.

Ready-made prompts show up as commands in the assistant, such as `/dali:weekly-digest` in Claude Code.

- `weekly-digest`: your focus, meetings and inbox, with a suggested next step.
- `meeting-prep`: an agenda and talking points for an upcoming meeting.
- `project-status`: a status report draft for a project you are on.
- `sprint-planning`: a candidate next sprint for a project.
- `standup`: a short standup summary from the current board.
- `retro`: retrospective notes for a recent sprint.

## Review or revoke access

Open [Settings, Connections](/settings/connections) and find **AI & connected apps**. Each connected app shows its name, the access you gave it, when you authorized it and when it was last used.

Select **Revoke**, then **Revoke** again to confirm, to cut off an app right away and sign it out. You can authorize it again at any time. A connected app also appears under **Where you're signed in** in [Settings, Sign-in & security](/settings/security), where **Revoke** does the same. The list reads "No apps have access" when nothing is connected.

Revoke any app you no longer use, or that you don't recognize.
