---
title: Projects
summary: Find a project, read its page and tabs, see who can edit what, change project settings, and preview the partner and public views.
paths: [/projects, /projects/:id, /projects/:id/partner-view, /projects/:id/public-view]
keywords: [project, hub, project page, progress, drive, project details, settings, showcase, dali.website, partner view, public view, template, team, challenge, new project]
questions: ["How do I find a project?","Who can change what on a project?","How do I publish a project showcase?"]
---

Projects are the lab's client work. The [Projects hub](/projects) lists every project, and each project has its own page with its plan, tasks, files and details. For the tasks themselves, see [Tasks and the project board](/help/articles/tasks). For files, see [Project files and sharing](/help/articles/project-files).

## Find a project

Open [Projects](/projects) from the sidebar. Every lab member can see every project.

- Type in the search box to match a project name or a partner name.
- The list opens on the current term. Use the term menu at the start of the row to see another term, or pick **All terms** to see every project.
- Use **Filter** to narrow by **Status**, **Website** or **Partner**. **Clear** resets the search and filters and keeps the term.
- Click a project to open it.

The **Website** filter is about the public showcase card, with values like Live, In review, In progress, Not started, Archived and Not written up.

## Start a project

Only Core can create projects. Click **New project** on the hub, then fill in a name, an optional description, a status, a start term and a partner. If your lab has project templates, pick one under **Template** to begin with its epics and structure. Pick **Blank project** to start empty. Click **Create** to open the new page.

## The project page

The top of the page shows the project's icon, name, a one-line summary, terms and roles. Below it is a row with the tabs on the left and the open tab's own buttons on the right, like **New** on Progress and **Upload** on Drive. On a narrow window those buttons shrink to icons, then fold into a **⋯** menu. The tabs are:

- **Overview**: where a project opens. It says what the project is and has its links, schedule, news, team and details.
- **Progress**: the Board, List and Timeline of epics, stories, tasks and sprints. See [Project progress, sprints and the board](/help/articles/project-progress) and [Tasks and the project board](/help/articles/tasks).
- **Drive**: the project's documents and files.
- **Mentorship**: this term's mentor pairings and their weekly notes. Only visible to lab mentors and Core.

## Overview

- **About**: what the project is, and anything the team wants people to know, like how they work.
- **Links**: the live site, Slack channel, Figma files, repositories and any other link the team added. Below them are the documents the team pinned, the product requirements and the latest statement of work, if you can open them.
- **Schedule**: the next team meetings, partner meetings and sprint. Everyone in the lab sees which days and times the regular team and partner meetings are. The place, **Join video** and **Open notes** show only to the project team, Core and people invited to the meeting.
- **What's new**: documents, files and meeting notes added in the last 30 days, and people who joined the team. You only see items you can open.
- **Team**: this term's team. Click a person to open their profile, or **Past terms** to see earlier teams.
- **Details**: the partner and its contacts, the principal investigator, how many terms in the project is, and the team email.

The project team and Core also see this term's challenge for each role. Core also sees **For Core**, with the payroll chart string, the renewal decision date and a link to the activity log.

### Make it yours

If you are on the project or in Core, you can edit these on Overview:

- **Summary**: click **Add a one-line summary** under the project's name, or click the summary to change it. It holds up to 140 characters. Press Enter to save or Escape to cancel.
- **About**: click **Edit** and write. It saves as you type, and other people can edit at the same time. **How we work**, **Words we use** and **This term** each add a heading to start from. Click **Done** when you finish. If the project has a partner, they read About in the partner portal too.
- **Links**: click **Add link** and paste an address. The name is optional. To change a link, point at it and click the pencil, where you can also remove links you added. The live site, Figma files and repositories can be renamed there, but their addresses are in **Details**. A project can have 20 added links.

## Who can change what

- **Everyone in the lab** can read any project page.
- **Core, and anyone staffed on the project in any term**, can edit content: rename the project, change its icon, edit the summary, About, links and details, work with epics, stories and tasks, and manage the project's files. Everyone else sees the same page read-only.
- **Only Core** can change project scope and settings: status, visibility, recording policy, declared roles, terms, challenges, partner links and principal investigators. Only Core can also change the calendar email, GitHub team, Slack channel and repositories in **Details** on Overview. Everyone else on the project sees those four as text when editing. Repositories are `https://github.com` links in the lab's GitHub organization. Core changes a team member's level on that person's profile.

Core sets the principal investigator for this term or a later one with the pencil beside it in **Details** on Overview. The pencil beside the partner links or unlinks partners.

## Team email group

When Core finalizes staffing for a project with **Create team email group** ticked, the project gets a Google Group named after it, like `project-alpha-team@dali.dartmouth.edu`, and everyone confirmed on the roster who has a DALI email is added. Running finalize again adds anyone new. The step only runs in production. See [Running staffing](/help/articles/running-staffing).

## Project settings

Core and staffing leads see a gear at the right end of the tab row, which opens **Settings**. It is also in the ⋯ menu. Staffing leads can read it, but only Core can change it, save a template or delete the project. It holds:

- **Status**: Active, Paused or Archived.
- **Visibility**: a private project is left out of project dropdowns on forms. It is still listed on the hub and in search, and its team still sees it.
- **Meeting recording**: turn meeting recording off for this project's meetings.
- Declared roles (domains), the project's terms, and a written challenge for each role in each term. The current term's challenge shows on Overview to the project team and Core.
- **Save as template**: turn the project's structure into a template for new projects.
- **Danger zone**: **Delete project** asks you to type the project name first. It is blocked while the project still has things attached, and the message lists what.

## Partner view and public view

Each project has two previews. The project's page-bar menu lists the other views, so from the project page you can choose **Partner view** or **Public view**, and from either preview you can go back to **Internal view**.

- **Partner view** shows what a partner organization sees on its portal: the description, the current team, the plan timeline with epics and stories, and the files and documents your team shared with the partner. Tasks and cancelled epics are never shown. Any lab member can open the preview.
- **Public view** is the project's card and write-up as [dali.website](https://dali.website) shows it. Edit it in place: the public name, a one-line statement, year, product, sector, tech, partner, links, the write-up sections and a media gallery. Core or anyone staffed on the project can edit the content and click **Save changes**.

## Publish a showcase

The status menu at the top of **Public view** has Not started, In progress, In review, Live and Archived. Only Core can change it. Choosing Live asks you to confirm, because it makes the project visible to anyone on the internet at dali.website. Anything other than Live keeps the project off the site.
