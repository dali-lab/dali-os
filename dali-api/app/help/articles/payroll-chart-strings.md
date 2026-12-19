---
title: Payroll chart strings
summary: Add a project's payroll chart string for a term, find a grant or lab line from Dartmouth, and read what Dartmouth's ledger says about each string.
audience: [core, admin]
flag: chart-string-ledger
paths: [/projects/:id]
keywords: [chart string, payroll, PTAEO, GL, grant, award, RAPPORT, OSP, ledger, subactivity]
questions: ["How do I add a chart string for next term?","What does Turned off mean on a chart string?","Why does a grant say payroll isn't accepted?"]
---

Each project has a payroll chart string for each term, in **Payroll chart strings** on the project's Overview. Only Core can see and change them. A project with no string for a term charges the lab GL. Every string is checked against Dartmouth's ledger when it is saved and again each day.

## Add a chart string

Click **Add a chart string**, then pick the **Term** and the **Project type**.

- For **DALI PTAEO** and **Other PTAEO**, the **Grant** box lists DALI Lab's grants from Dartmouth. Typing searches every Dartmouth grant by name, project number or award. Picking one fills in the chart string and the RAPPORT title.
- For **DALI GL** and **Transfer GL**, **Pays for** lists the lab's lines from Dartmouth, such as 4000 Projects or 3200 Technigala. Picking one fills in the chart string.

You can also type a string. FP number and AWD still come from the RAPPORT email.

## What Dartmouth says

A card under the chart string shows what Dartmouth's ledger says about it. A string Dartmouth rejects still saves, with a warning, because a new award or line can be about to open.

- **Valid**: the GL line is allowed.
- **Turned off**: Dartmouth no longer accepts the GL line. Old Magnuson Center lines (entity 18, org 722) show this, with the lab line to use instead.
- **Active**, **Closing**, **On hold**, **At risk** and **Closed**: the grant's status at Dartmouth.
- **Payroll**: whether Dartmouth accepts payroll on the grant today. A grant whose award has ended says **Not accepted**.
- **Not in Dartmouth yet**: the grant isn't set up yet. New awards appear after OSP sets them up.

Saved strings for the current and next term show the same status. Older terms show it as plain text. A string a phone link damaged shows **Not valid**, with Dartmouth's matching string and **Use it**.

## Notifications

Admins get a notification when Dartmouth changes what it says about a string in use, and two weeks before a term when a sponsored project has no string for it.
