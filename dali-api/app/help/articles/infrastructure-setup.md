---
title: Setting up a project's infrastructure
summary: Create a project's database, Fly app, GitHub repo and team access in one run, and retry, cancel or remove what it made.
audience: [core, admin]
flag: infra-dashboard
paths: [/projects/:id, /projects/:id/infrastructure]
keywords: [infrastructure, setup, neon, fly, github, database, deploy, repo, template]
questions: ["How do I start a setup for a project?","What do I do when a setup step fails?","How do I remove what a setup created?"]
---

Setup creates a project's database on Neon, its app on Fly, its code on GitHub, and connects them. Only an Admin can run it, cancel it, retry or skip a step, or remove what it created. Core can follow a run on the project's infrastructure page, and everyone else sees the result there.

## Start a setup

Open the project's **Infrastructure** page. On a project with nothing set up, click **Set up infrastructure**, or **Link existing** to pick a Fly org and Neon databases the project already has. A project that only has a database shows **Set up a Fly app** at the top of the page, which sets up just the app. Each part has its own checkbox, so you can set up only some of them:

- **Database on Neon**: a database in the lab's Neon organization, with an optional staging branch that sleeps when idle. New databases get a limit of 1,000 compute hours and 100 GB of data transfer a month, and 10 GB of storage per branch, so a runaway database can't use unlimited resources.
- **App on Fly**: pick one of the Fly orgs DALI OS already has a token for, or choose **New org for this project**. For a new org, create it in Fly with **New org in Fly**, create an org token on the org's Tokens page, and paste the token. The dialog checks the token and the app name before **Set up** turns on. The app starts as shared 1x with 1 GB in Virginia and sleeps when idle. **Change** offers a few other sizes.
- **Code on GitHub**: start from a lab template or an empty repo. Each template shows whether it already deploys to Fly, only needs deploy files added, or needs a Dockerfile. The repo is private, and **Project team write access** gives the project's GitHub team write access.
- **Connect them**: sets the database address on the app, stores a deploy token on the repo, and adds the deploy files and workflow when the template doesn't have them. It stops if the app or database is protected or already belongs to another project, and it only stores a deploy token on a repo in the lab's GitHub organization. Each connect is recorded in the audit log.

On a project that only has a database, **Set up a Fly app** offers just the app and connects it to that database.

## Follow the run

Setup runs one step at a time: database, app, repo, connect, deploy files, team access and first deploy. You can leave the page and come back, because the run keeps going. The last step follows the first deploy in GitHub Actions and links to the run.

Team access makes the project's Vaultwarden group when it has none, gives the GitHub team access, and lists the people to invite to the Fly org. Fly invites are sent from Fly: use **Copy emails** and **Invite in Fly ↗**.

## When a step fails

A failed step shows a plain message and keeps everything that was already made. Click **Retry** to run just that step again, or **Skip** to move on without it. A repo secret or deploy file can't be written when the DALI OS GitHub App is missing a permission, and the message names the permission.

## Cancel and resume

**Cancel setup** stops after the current step. **Resume setup** continues from the next step.

## Remove what setup created

**Remove what setup created** lists every database, branch, app and repo the run made, by name, and deletes them after you confirm. Nothing is removed automatically. The GitHub team and the Vaultwarden group stay. Protected DALI OS apps and databases can't be removed this way.
