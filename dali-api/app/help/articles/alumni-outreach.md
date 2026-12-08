---
title: Alumni roster and outreach
summary: Invite alumni to DALI OS from the Roster tab and track which alumni Core has contacted for initiatives on the Outreach tab.
audience: [core]
flag: alumni-outreach
paths: [/core/alumni]
keywords: [alumni, alum, roster, invite, outreach, initiative, role, email, follow-up, nudge, no reply, panelist, batch]
questions: ["How do I invite alumni to DALI OS?","How do I track which alumni Core has contacted?","What is the difference between the Roster and Outreach tabs?"]
---

The **Alumni** page under Core has two tabs. **Roster** shows every alum and how far each has got onto DALI OS, and is where invites go out. **Outreach** tracks which alumni Core has contacted about an initiative, such as a panel or a meetup. Only Core members can see the page, and any Core member can use all of it.

## Roster

The Roster tab lists everyone whose membership is Alumni. Each row has a stage, worked out from their invite and sign-in history:

- **Not invited**: no invite has been sent.
- **Invited**: an invite went out and its link is still valid.
- **Link expired**: the latest invite was never used and its link has expired.
- **Signed in**: the alum used an invite or has signed in, but has not finished onboarding.
- **Onboarded**: the alum finished onboarding.

The stage strip above the table shows how many alumni are in each stage. Selecting a stage filters the table. The table can also be filtered by class year or searched by name, and **Display** turns columns on and off. The Contact email column shows the address an invite or email would go to. An alum whose only address ends in dartmouth.edu gets a **Dartmouth address only** chip, since that address may no longer work after graduation.

### Send invites

**Send invites** acts on the rows currently shown. The dialog asks for a batch name and shows how many invites go to personal addresses and how many to Dartmouth-only addresses. Alumni with only a Dartmouth address are left out unless **Include alumni with only a Dartmouth address** is switched on. Alumni already invited in the same batch are skipped. Large batches are queued in chunks, and the dialog stays open with a running count while they go out.

### Work with selected rows

Selecting rows opens a bar at the bottom of the table. Shift-click a second checkbox to select every row between it and the last one clicked. ⌘A (Ctrl+A on Windows and Linux) selects every row shown, and Esc clears the selection.

- **Send invite** sends a first invite to selected alumni who have not been invited.
- **Send new link** sends a fresh link to selected alumni whose link expired or who used a link but have not onboarded. A new link can't be sent again right after the last one.
- **Set batch** labels the selected rows with a batch name.
- **Copy emails** copies the contact addresses of the selected rows.
- **Add to an initiative** adds the selected alumni to a role on the Outreach tab.

When a selection mixes alumni who can and can't be sent a link, the bar sends to the eligible rows and says how many were skipped.

## Outreach

The Outreach tab is a board of cards. Each card is one alum on one role of one initiative, so an alum can have several cards.

### Initiatives and roles

An initiative is a panel, meetup or similar effort. It has a name, optional dates or a linked community event or meeting, an owner, and roles. A role has a name and a number of slots, such as Panelist with three slots. Roles with no number count as one slot.

To create one, open the initiative filter in the toolbar and choose **New initiative**. The same menu edits an existing initiative.

Each role that still has open slots shows a dashed card at the top of the Not asked column, such as "Panelist · 1 open". Slots fill as cards reach Confirmed.

### Add alum

**Add alum** puts an alum on a role as a Not asked card. The dialog searches alumni and shows class year and city. It warns when the alum declined the same role or initiative before. The person who adds the alum becomes the card's owner unless another owner is chosen. An alum can have only one open card per role, and the dialog reports how many were skipped when some already had one.

### Statuses

- **Not asked**: the alum has been added but not contacted.
- **Asked**: the alum has been emailed.
- **Replied**: the alum answered.
- **Confirmed**: the alum agreed. Confirmed cards fill the role's slots.
- **Declined**: the alum said no. Declined cards fold into a column on the right when **Show declined** is on in Display.

Cards move between statuses by dragging on the board or by changing the status on the card's side panel. Moving a card to Asked makes the person who moved it the owner when it has none.

### Board and list

The toolbar switches between **Board** and **List**. The board can be grouped by status, initiative or owner from **Display**. Grouped by initiative, each column is one initiative with its dates, owner and role slots, and cards stay with their own role. The list has columns for alum, initiative, role, status, last email and owner, with the least recently emailed alumni first. Cards can be filtered by initiative or searched by name.

On the board, a card shows a days-since-email chip once it is Asked. The chip turns amber after 10 days. A **Not on DALI OS** chip marks alumni who have not onboarded.

### Email an alum

Opening a card shows the alum's side panel with status, owner, roster stage and the date of the last email. **Send follow-up** opens a message prefilled from the alumni outreach email template, which can be edited before sending. Selecting several cards and using **Send follow-up** in the bottom bar emails them all. The email goes to the contact address shown on the roster, and the panel warns when that is a Dartmouth address only.

Sending an email records the date, moves a Not asked card to Asked, and adds the subject to the card's activity. The message body and address are not stored on the card.

### No reply reminder

When an alum has been in Asked for 10 days since the last email, the card's owners get a notification that the alum has not replied. The reminder comes once per email, and a new follow-up starts the count again. Owners choose how they receive it in notification settings. In-app and the daily digest are on by default.

### Other initiatives

The alum's side panel lists **Other initiatives**: every other card for that alum, with its initiative, role and status, including archived ones. This shows who has already been contacted or declined before Core adds them to something new.

### Archiving

Confirmed and Declined cards are archived automatically 14 days after their initiative ends. Initiatives with no end date and no linked event or meeting are never archived automatically. Archived cards still appear under Other initiatives.
