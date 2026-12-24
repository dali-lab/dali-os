---
title: Running staffing
summary: For Core and Admins, how to set up the term's forms, place members on the staffing board, review level ups, finalize projects and issue term agreements.
audience: [core, admin]
paths: [/core/staffing, /core/intent-to-work, /core/project-bids, /core/level-up, /core/term-forms, /core/term-forms/:slot, /projects/staffing, /projects/intent-to-work, /projects/project-bids, /projects/level-up]
keywords: [staffing board, planned spots, tentative staffing, team size, funding, waitlist, possible hire, finalize, finalize all, intent to work, project bids, level up, term agreements, domain eligibility, unassigned, term channel, external mentor]
questions: ["How do I set up the term's staffing forms?","How do I place members or waitlisted hires on the staffing board?","How do I finalize staffing and issue term agreements?"]
---

Staffing is the term-by-term process that places members on projects. Core members and Admins run it from four pages under Core: **Staffing**, **Intent to Work**, **Project Bids** and **Level Up**. Members never see these pages. They only fill out forms. See [How staffing works](/help/articles/staffing) for the member side.

Each term has its own staffing round, created the first time someone opens one of these pages for that term. Every page has a term picker, so you can look at earlier terms too.

## Set up the forms

Intent to Work, Project Bids and Level Up each read from a form you connect for the term.

1. Open the page, for example [Intent to Work](/core/intent-to-work), and choose **Advanced settings** (it says **View settings** if you can't change them).
2. Under the form field, pick a form and choose **Save**. If another term already uses that form, you are asked to confirm moving it.
3. Turn on **Open for submissions**. Until you do, members can't fill the form.
4. Use **Send to members** to open the Announcements composer with the form attached. Connecting a form does not tell anyone.
5. Map the form's questions to columns and choose **Save columns**. The roles that matter are:
   - Intent to Work: a **Status** question for each term you care about, with each answer mapped to Returning, Off this term, Graduating, On leave or Unsure.
   - Project Bids: three **Project** picks, in order, plus **Submitted by** and **Hired roles**. The mapping is not complete until all three picks and both of those are placed. To let members bid only on projects that need their roles, set each pick's data source to **Projects that need my roles in a chosen term** and choose the term. Each member then sees only projects with spots planned in [Planning](/core/partners/planning) for a domain they're hired in, and a pick outside those is refused when they submit.
   - Level Up: **Applying In** (the domain) and **Applying For** (the level), which enable the Level Up button, plus **Submitted by**.
   - Anything else can be a view-only column.
   - Any slot can also add automatic columns that fill themselves from the member's record: **Project history** (every project and the terms they worked on it), **Terms in lab** (the count and each term) and **Current role** (each domain and level, plus any Core title, from their latest term).
6. Optionally use **Lock the app** to require an audience to fill the form before they can use the rest of the app. The choices are everyone active this term, returning members, new members or mentors. A member fills a locked form once.

An AI assistant connected to DALI OS can do steps 2, 3 and 6 for any term. Ask it to connect a form, open or close one, or lock the app, and name the term, such as "close the 26F Project Bids form". It can also tell you which terms a form is connected to. Mapping columns stays on the page.

A banner on a page warns you if the mapping has a problem. Submissions are still recorded, but the affected columns won't feed staffing until you fix it. The Staffing board shows a warning when no Project Bids form is connected.

## Review submissions

Each of the three pages is a table of submissions for the term. You can search by name or email, and filter by term, domain and any column. Choose a member's name to see their full submission.

- Intent to Work tells you who is returning, off, graduating, on leave or unsure.
- Project Bids shows each member's ranked picks. Bids appear on the board as the member's top choices.
- Level Up shows who is asking to move up, and in which domain.

## Review a level up

On [Level Up](/core/level-up), a row with a target domain and level has a **Level Up** button, labeled with the target such as **Level Up → P2**. Choose it, then confirm in **Confirm Level Up**. This sets the member's level in that domain. A row that is already at the target shows **Promoted** instead. A row with no mapped target shows a dash. Only Core and Admins can do this.

## Place people on the board

[Staffing](/core/staffing) is a board with one column per project, plus an **Unassigned** column on the left for people who are not placed yet. Drag a member card between columns to place or move them. You can also open the **⋯** menu on a card and choose **Move to**. **Also place on** in the same menu puts them on a second project and keeps the first. Edits show up live for other Core members viewing the same term.

- Choose a card to open the member's bid in the side panel, beside the board. The panel shows the member's domains and where they're placed, their ranked projects, their general answers, and their answers for each project. Press **Place here** next to a ranked project, or pick any other project from **Place on another project**, which shows how many people each project has. The next bid in that column opens. Use the arrows in the panel header, or **J** and **K**, to move between bids. A card that says **Bid unresolved** means none of their picks matched an open role, so place them yourself.
- On a card, choose a domain, such as **Data Dev P1**, to open its menu. On a project, tick the domains the member is placed in there. Under **Hired level**, set their level in each domain, which is the highest level they can be staffed at in it. A level with an amber arrow is a promotion: it asks you to confirm, takes effect right away rather than at finalize, and sends Admins a notice. **Add a domain** gives them another one at the level you pick.
- Beside each project's name, choose the count, such as **3 of 4**, to see what [Planning](/core/partners/planning) set for the term: the spots in each domain next to how many are placed so far, the team size, the PI, the partner's funding and fee, and the planning note. Projects with nothing planned show only how many are placed.
- On a card in a project column, the **Mentor** or **Mentee** menu sets how that person is paired for mentorship. It defaults to mentor at P3.
- **Add member** puts someone who did not bid onto the board, in Unassigned. It can also add an external mentor to a project with **Add as external mentor**, choosing the project and domain, then **Add mentor**.
- Use the search box and the domain picker to narrow the board.
- Choose **Remove from** in a card's **⋯** menu to take a member off a project, or off the board if they were added by hand. You are asked to confirm.
- Dragging someone off a project they were already finalized on also asks you to confirm, because they come off its roster right away. DALI OS doesn't remove them from the project's Slack channel, GitHub team or email group, so do that yourself.

Placements on the board are proposed until you finalize.

## Hire someone off the waitlist

If the meeting finds a project can take one more person, you can try someone from the hiring waitlist on the board before deciding.

1. Pick a domain in the domain picker, or search for a name. People on that domain's waitlist who would start this term show at the top of **Unassigned**, in waitlist order, under **Waitlist**. They are not hired yet.
2. Drag one onto a project. They become a **possible hire** on that project, at P1 in the domain they are waitlisted for. Nothing is sent to them. You can move them, try them on another project, or choose **Remove from** in their **⋯** menu to take them off. Taking them off the board leaves them on the waitlist.
3. When the room agrees, press **Accept** on their card. This does the same as **Accept** on [Waitlists](/hiring/waitlists): they become a member, get their DALI Google account and receive the acceptance email right away. You can't undo it. If someone ranks higher on that domain's waitlist, the confirm step says so. They stay where you placed them.

A project with a possible hire can't be finalized until you accept or remove them. Finalizing never accepts anyone. If a possible hire is accepted into another domain or removed from the waitlist somewhere else, their card turns amber and says so. Remove them before finalizing.

## Finalize staffing

Finalizing locks in a project's roster. Each project column shows its state under the name: **Not finalized**, **Finalized**, or how many changes there are to finalize. A banner above the board lists projects with unfinalized changes.

1. Choose **Finalize** in the column. On a finalized project, open the **⋯** menu and choose **Finalize again**.
2. Check the project's **PI** for the term. Picking someone else saves right away, the same as on the project page.
3. Pick the steps to run:
   - **Propagate assignments** confirms proposed placements. Members are notified, and any promotions are noted for Admins.
   - **Post roster to Slack**, with a channel name. The welcome post names the PI above the team. If a welcome was already posted for this project, pick **Edit that post** to fix it in place with the current team, or **Post a new one**. A welcome posted before this choice existed can't be edited, so a new one is posted.
   - **Set up GitHub teams**, with a team name.
   - **Create team email group**.
4. Choose **Finalize**. It is safe to run again, for example if a placement changes later.

The Slack, GitHub and email steps only run in production. On staging they are skipped. If a mentor on the project is not yet P3, the modal names them and offers to promote them, and you can uncheck that. Nobody is promoted unless they are named there.

To do several projects at once, choose **Finalize projects** at the top of the board. Projects with something to finalize are ticked for you, and one with a possible hire can't be ticked until you accept or remove them. Placements are always confirmed. Slack, GitHub and email are optional steps you turn on for the run. It also names every mentor it would promote to P3, with their project. When it's done, you see what happened on each project and can review the mentor pairings.

## Term Slack channel and agreements

**Term setup** at the top of the board has two steps for after placement:

- **Slack channel**: enter a channel name and choose **Create**. This creates the channel on Slack and invites all Core, Admins and everyone staffed on a project this term.
- **Agreements**: choose **Issue**. It shows what will be sent and to whom, then **Send** puts the term's recurring agreements in force and sends sign requests to the staffed roster. Finalize staffing first, because only finalized people are included. Running it again only reminds people who haven't signed.

## Domain eligibility

A member's domain level is changed on their board card (see above) or from the Level Up page. Changing a level on a card also updates their proposed placement in that domain, so the level that gets confirmed matches.
