---
title: Project infrastructure
summary: See whether a project's apps and databases are running, what they cost, and who has access, and how Core manages access and limits.
flag: infra-dashboard
paths: [/projects/:id, /projects/:id/infrastructure]
keywords: [infrastructure, fly, neon, database, hosting, cost, vaultwarden, vault, passwords, secrets, group, access]
questions: ["How do I see whether my project's app is running?","How do I see what a project costs?","Who has access to a project's infrastructure?"]
---

A project's infrastructure is the Fly apps that run it, the Neon databases behind it, and the Vaultwarden group that holds its shared passwords. Anyone who can open the project can see how it is doing.

## Open the page

On a project's overview, the **Infrastructure** card shows the status, what the project cost this month and last month, and how many people on the team have access. Click **View** to open the full page. Projects with no infrastructure linked have no card.

## Read the status

The banner at the top says **Everything is running** when nothing is wrong. It counts things to watch and says when the last check ran. Checks run about once an hour.

- An app is down when its health checks fail, or when it has no running machine and isn't set to sleep when idle.
- Something to watch is an app that used more than 90% of its memory, an app with more than 1% server errors over the last week, or a database that used more than 75% of its monthly limit.
- A database that reached its monthly limit is stopped until the limit is raised or the month ends.

An app that sleeps when idle shows as **Asleep**. That is normal and not a problem.

If Fly stops accepting a project's org token, an amber banner says when Fly was last checked. Fly rows and Fly cost stay as of that date, and Neon stays current.

## What the rows show

**Apps on Fly** lists the project's apps, with anything that needs a look first, then running apps by traffic, then the rest. Apps asleep for 30 days or more fold into one row. Each app shows how many of its machines are running and a one-line summary of its traffic.

**Databases on Neon** shows each database on its own, with its region and cost this month. Its branches appear as a tree, the way Neon shows them, with the default branch marked **Default**, and each branch says whether it's running and when it was last active. When a project has more than one database, one with nothing running folds into a single row. Click a row to open it in Fly or Neon.

## Usage and cost

Costs are estimates. Neon's come from its published rates and Fly's from machine hours at Fly's published rates. Credits, discounts and other regions aren't included, so the provider's invoice is the one to trust. The chart switches between requests, errors, memory and database usage over the last 7, 30 or 90 days. Drag across the chart to zoom in.

Only Core sees the links to Fly and Neon billing.

## Your access

Members see a **Your access** line with their own state in Neon, Fly and Vaultwarden. Neon access follows staffing and is added automatically. Fly and Vaultwarden are added by Core. When something is missing, the line says what Core will do.

## For Core

The page shows everything members see, plus **Team access** with one row per provider.

- **Neon:** people are added from staffing. Staffed people are invited to the lab's Neon org and given access to the project's databases, and people who leave the team lose that access. Neon sends each new person an invitation by email.
- **Fly:** the row names anyone on the team who isn't in the project's Fly org. Click **Copy email** and then **Invite in Fly** to add them. Fly invites stay manual.
- **Vaultwarden:** the row names who isn't in the group and who isn't confirmed yet. **Add to group** adds everyone staffed who is missing. **Manage** opens the group.

The [infrastructure console](/help/articles/infrastructure-console) in Admin shows what needs Core across every project. When a database is stopped by its limit, **Raise limit** sets a higher monthly compute limit.

### Link a Fly org or a database

Only Core and Admin can link infrastructure to a project. The settings tab, the gear at the right end of the tab row, links a Fly org, Fly apps or a Neon database and picks the Vaultwarden group. When a Fly org token stops working, **Paste a new token** saves a new one.

A Fly app or Neon database can belong to one project only, so one that another project already has can't be linked. Protected platform apps and databases, including the ones DALI OS itself runs on, can't be linked to any project, and staffing never adds anyone to them.

### Manage a Vaultwarden group

Each member shows as **Confirmed**, **Not confirmed**, **Invited** or **Revoked**, with whether two-factor sign-in is on. People who aren't staffed this term are marked, with the last term they were staffed.

- **Revoke** blocks a person in every group in the Vaultwarden org until they are restored. **Restore** lifts it.
- **Remove** takes a person out of this project's group. Nothing removes people automatically, so someone who left the team stays until Core removes them.
- **Re-invite** sends a new invitation to someone who hasn't accepted.
- **Add to group** adds a staffed person who is missing.

Under the members, **Collections the group can open** lists each collection with its item count and how often it was opened in the last 30 days. Collection names are encrypted in Vaultwarden, so each one shows its external ID, or a short ID when it has none. **Edit** changes which collections the group can open, and **Open in Vaultwarden** opens the collection in the web vault.

After someone accepts a Vaultwarden invite, a Core member still confirms them in Vaultwarden before they can open anything. Creating and naming collections also happens in Vaultwarden.

### Create a group for a project

Core or Admin opens settings (the gear at the right end of the tab row) and picks **Create a group for this project** under **Vaultwarden group**, then save. The new group is named after the project, and everyone staffed on the project this term is added to it. People who aren't in the lab's Vaultwarden yet get an invite email. A group can be linked to only one project.
