---
title: Infrastructure console
summary: See what needs Core across every project's apps, databases and shared passwords, and clean up what is no longer used.
audience: [core, admin]
flag: infra-dashboard
paths: [/admin/infrastructure]
keywords: [infrastructure, console, fly, neon, vaultwarden, cleanup, branches, limit, quota, needs you, link, assign]
questions: ["What does Needs you show?","How do I delete unused apps and databases in bulk?","How do I see projects by cost?"]
---

The infrastructure console in Admin is where Core sees what needs a person across every project's Fly apps, Neon databases and Vaultwarden groups. It reads what the last check found. **Check now** runs a new check, and the time under the title says when the last one ran. The number beside **Infrastructure** in the sidebar counts the items under **Needs you**.

## Needs you

Each item has a tag, a title, a short line of detail, an action and **Open**, which goes to the project's [infrastructure page](/help/articles/infrastructure).

- **Access:** someone on a project's team isn't in its Fly org. **Invite in Fly** opens the org's members page and **Copy email** copies the addresses. **Review** lists people who are no longer staffed but still in a Vaultwarden group, and each one leaves the group only when you remove them there. **Open in Vaultwarden** is for people who haven't been confirmed yet, since confirming happens in the web vault. **Add** puts staffed people who are missing into their project's group.
- **Limit:** a database has used 75% or more of its monthly compute limit. **Raise limit** sets a higher one, and a database stopped by its limit restarts right away. Core also gets a notification at 75% and again at 90%, once each month for each database.
- **Cleanup:** Neon branches nobody has used for 30 days, and Fly apps that have been asleep for 90 days, grouped by project. **Review** lists every name. Default, production and staging branches, protected apps and databases, and branches other branches were made from never appear. DALI OS preview apps are included once they have been asleep for 90 days, even if their pull request is still open.
- **No owner:** databases in the shared Neon org that no project has, with the ones whose name matches a project. **Assign** adds a database to the project it matches. Fly orgs with a saved token that no project uses, and projects whose Fly org has no token, open the **Link a Fly org** dialog. Only an Admin can assign a database or link a Fly org, so Core who aren't Admin see **Admin only** on those rows. Vaultwarden groups that no project links are listed so you can link them from the project's settings.

## Delete in bulk

Only admins can delete. In the review list you can untick anything you want to keep. Type the number shown to confirm, and the items are removed one by one. When some can't be deleted, the message after the run says how many were deleted, which ones weren't, and why. Everything deleted is recorded in the audit log.

## Projects

The table lists each project with infrastructure, ordered by what it cost last month. A line under the name says when something is wrong, such as an app near its memory limit or a database near its limit. Click the name to open the project's machines and databases, where Core can start, stop, resize and destroy machines, set database limits and delete branches. DALI OS's own apps and databases are marked **Protected** and refuse every change from here. Click the arrow to open the project's infrastructure page. Projects with nothing linked are gathered into one line at the bottom.
