---
title: Project infrastructure
summary: See a project's Fly.io apps, Neon databases and Vaultwarden group, ask Core for a change, and, for Core, manage who is in each Vaultwarden group.
flag: infra-dashboard
paths: [/projects/:id, /admin/platform/infrastructure]
keywords: [infrastructure, fly, neon, database, vaultwarden, vault, passwords, secrets, collections, group, 2fa]
---

Each project page has an **Infrastructure** section on its **Project details** tab. It shows the project's Fly.io apps, Neon databases and Vaultwarden group, as of the last sweep. The sweep runs on a schedule, so a change can take a little while to show.

## See your project's Vaultwarden group

Vaultwarden is the lab's password manager. Each project can have one group in it, and the group decides which collections of shared passwords the project's people can open.

- If you are staffed on the project, or you are Core, you see who is in the group, each person's status (invited, needs confirm, confirmed or revoked), whether they have two-step login on, and who is staffed but not in the group yet.
- Everyone else who can see the project sees counts only, with no names, emails or statuses.
- The collections table shows how many items each collection holds and how often they were opened in the last 30 days. It says "Events off" when Vaultwarden isn't recording activity.

If you're staffed and not in the group, ask Core to add you. After you accept the invite email, a Core member still has to confirm you in Vaultwarden before you can open anything.

## Ask for a change

If you're staffed on a project that has infrastructure linked, click **Request a change** in its **Infrastructure** section, say what you need, and send it. Core picks it up, and your past requests are listed under the button.

## Link a project to a group

Only Core can link a project to a Vaultwarden group. Open the project, click **Edit** on **Infrastructure**, and pick a group under **Vaultwarden group**, or pick **Create a group for this project** to make one named after the project with its staffed people in it. A group can be linked to only one project. Staffed members can still edit the Fly.io and Neon details, but their saves never change the group.

## Manage a group (Core)

Core manages groups from [Infrastructure](/admin/platform/infrastructure) in Admin. Open a project's card to see its group.

- **Add staffed people** adds everyone staffed this term who isn't in the group yet, and invites anyone who isn't in the lab's Vaultwarden yet. It never removes anyone, and it never brings back someone who was revoked.
- **Remove** takes one person out of the group after you confirm. It adds no one. They keep their Vaultwarden account and their other groups.
- **Revoke** blocks a person from the whole lab vault until you **Restore** them. **Re-invite** sends a new invite to someone who hasn't accepted. Owners and admins are managed in Vaultwarden itself, so these buttons don't show for them.
- **Collections this group can open** sets which collections the group can open. Collections the group already had keep their settings, such as read-only.

Two things still happen in Vaultwarden itself: confirming people who accepted their invite, and creating or naming collections. A collection shows here by its external ID, so set one in Vaultwarden to give it a readable name.

Groups that no project links show under **Not linked to a project**.
