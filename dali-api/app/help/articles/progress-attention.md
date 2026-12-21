---
title: Stuck work and the sprint check-in
summary: See which tasks and epics have gone quiet, fix them from the board, ask a teammate if they are still on a task, and what happens to untouched work when a term ends.
flag: progress-attention
keywords: [stale, stuck, quiet, attention, check-in, nudge, still on it, carried, overdue epic, needs attention, backlog clean-up]
questions: ["Why is a task outlined in amber?", "How do I ask a teammate if they are still on a task?", "What happens to old Backlog tasks at the end of a term?"]
---

The Progress tab points out work that has stopped moving, so the plan above the board does not quietly go out of date. This is for project teams on the Standard project board.

## What gets flagged

- **In progress** for 10 days with no change.
- **In review** for 5 days with no change.
- A task moved into a new sprint 3 sprints running.
- A task in the current sprint with nobody on it.
- An epic whose end date has passed while it still has open tasks.
- An epic that started a week ago or more and has no tasks.

A change means a status change, an edit, a comment, a file or a GitHub update. Done, Cancelled and archived work is never flagged, and neither is the Backlog. Core can change the 10, 5 and 3 in Admin, under Jobs, on the sprint rollover job.

Flagged tasks get an amber outline and a small chip on the **Board**, such as **10 days** or **In review 5 days**, and a chip in the **List**. On the **Timeline**, an epic past its end is outlined in amber, with a dashed bar from its end to today that says how many weeks over it is. Hover it to extend the epic or mark it done. Turn on **Needs attention** in **Filter** to show only flagged tasks.

## The sprint check-in

On the current sprint, the board shows a check-in above the columns. It lists what needs a look, one row each, with the fix beside it:

- **In progress** quiet: **Ask** the person on it, or move it **Back to To do**. If it is yours, the button reads **Still on it** and keeps the task from being flagged again until it goes quiet again.
- **In review** quiet: **Ask**, or mark it **Done**.
- Moved sprint after sprint: **Split** it or send it **To backlog**.
- Nobody on it: **Assign** someone.
- Epics: one row for all the epics past their end, and one for all the epics with no tasks. **Review** opens the list. For each epic past its end you can extend it to the sprint its last open task is in, or mark it done. For each epic with no tasks you can add a task or push it back a sprint.

Fixing a row removes it. **Dismiss** hides the check-in for that sprint. Only people on the project can use the buttons.

## Asking a teammate

**Ask** sends the people on the task a message that links to it, and also sends a Slack message if they have that turned on. A task can be asked about once every 3 days. Teammates can switch these messages off in notification settings, under **Stuck task check-ins**. To say they are still on it, they use **Still on it** in the check-in on the board.

## When a term ends

Once everyone has Progress attention turned on, the platform tidies up after each term:

- Finished epics that were planned to end by the end of the term are archived.
- Backlog tasks that nobody touched all term are closed, so the Backlog does not pile up.

Closed tasks show in the next check-in with **Undo** beside each one and **Undo all** for the lot. Undoing puts a task back in the Backlog.
