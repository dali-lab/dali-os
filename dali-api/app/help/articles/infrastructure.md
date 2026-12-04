---
title: Project Vaultwarden groups
summary: Link a project to a group in the lab's Vaultwarden, or create one from the project's staffing.
audience: [core]
flag: infra-dashboard
paths: [/projects/:id, /admin/platform/infrastructure]
keywords: [infrastructure, vaultwarden, vault, passwords, secrets, group]
---

Vaultwarden is the lab's password manager. Each project can have one group in it, and the group decides which collections of shared passwords the project's people can open. Only Core can link a project to a group.

## Link a project to a group

Open the project, click **Edit** on **Infrastructure**, and pick a group under **Vaultwarden group**. The same field is in each project's config in [Infrastructure](/admin/platform/infrastructure) in Admin. A group can be linked to only one project, so groups already linked elsewhere aren't offered.

## Create a group for a project

Pick **Create a group for this project** under **Vaultwarden group** and save. The new group is named after the project, and everyone staffed on the project this term is added to it. People who aren't in the lab's Vaultwarden yet get an invite email.

After someone accepts the invite, a Core member still confirms them in Vaultwarden before they can open anything. Creating and naming collections also happens in Vaultwarden.
