---
title: Tasks and the project board
summary: Who can change tasks, how a task's panel works, linking a GitHub issue, archiving finished work, and seeing your own tasks on My tasks.
paths: [/projects/:id, /notifications]
keywords: [task, board, kanban, start date, starts, part of, search, status, checklist, subtask, comment, epic, story, user story, sprint, timeline, archive, github, issue, deadline, assignee, blocked, my tasks, backlog]
questions: ["Who can change tasks on a project?","How do I link a GitHub issue to a task?","How do I archive finished tasks?"]
---

Each project has a task board and a plan, both on the **Progress** tab of the project page. Tasks are the work, stories and epics group the work, and sprints are the weeks it lands in. The Tasks and Plan views with their Board, List, Timeline and Outline layouts, sprints, deadlines and filters are covered in [Project progress, sprints and the board](/help/articles/project-progress). Your own assigned tasks from every project are collected on [My tasks](/notifications).

## Who can change tasks

Core and anyone staffed on the project, in any term, can create, move, edit and comment on tasks. Everyone else can open the project and read tasks but not change them. The board and the task window simply hide the buttons they cannot use.

## Create and edit a task

Press **C** or choose **New task** to open the new task dialog. Only the title is required. Tasks outside Backlog get a default deadline when you leave it empty, and a task moved to **In progress** with nobody assigned is assigned to you.

Select a card to open the task in a panel beside the page. Every field saves as you change it, including status, assignees, deadline, epic, story, **Blocked by** and the description. You can assign anyone on the project team. Someone already assigned stays on the task after they leave the team, until you remove them. The **Part of** list has a search box, and typing shows matching epics and stories. **Starts** offers **Today**, **Start of next sprint** and, when a task it waits on has a deadline, **After** that task is done, or **Other date…** for a calendar. **Sprint** lists **This sprint** and **Next sprint** first, then **No sprint**, then the other sprints. **Blocked by** lists open tasks in the same story first, then the same epic, and leaves out Done and Cancelled tasks unless they are already picked. Inside a task:

- **Checklist**: type an item and press Enter. Tick items off as you go. A task holds up to 100 items.
- **Files**: **Upload** to add new files to the project, or **Attach a file** to link one that is already in the project's Drive. **Unlink** detaches a file without deleting it. See [Project files and sharing](/help/articles/project-files).
- **Comments**: write a comment and use @ to mention someone, then click **Comment**. Mentioned and assigned people are notified.

**Delete** removes the task and its checklist for good, so use **Cancelled** if you only want it off the plan.

## Link a GitHub issue

If a repository is listed under the project's **Repositories** on **Project details**, a task shows a **GitHub** section. Core sets that list, and a task can only link to a repository on it. Pick the repository and click **Create issue**. **Unlink** removes the connection.

Linked issues stay in step with the task: closing the issue on GitHub moves the task to Done (or Cancelled if closed as not planned), and reopening it moves the task back to In progress. Assignees and comments also sync.

## Epics, stories and sprints

An **epic** is a large piece of work, and a **user story** sits inside an epic. Tasks attach to stories. Their status is worked out from their tasks, and a project manager can set it by hand. A **sprint** is a week, numbered from the start of the term, and you do not create sprints. Select an epic or a story to open its panel. See [Project progress, sprints and the board](/help/articles/project-progress) for the details.

## Archive finished tasks

Done and Cancelled tasks leave the board when they are archived. This happens by itself once a week, by default 7 days after a task was finished or cancelled. Archived tasks are hidden, not deleted.

## My tasks

[My tasks](/notifications) is in the sidebar. The **Project work** tab lists open tasks assigned to you (To do, In progress or In review) across all projects, soonest deadline first. They are grouped into **Overdue**, **Next 7 days**, **Later** and **No due date**, each with its project, status and date. A task that has been In progress with no updates for two weeks says so. Click one to open it on its project board. Tick the round box to mark it done, and choose **Undo** in the message if you ticked it by mistake. The **General** tab holds meeting RSVPs, mentions and other things that need you, and **History** shows everything you were sent, with its status. Search it, or use **Filter** to show only what is open or cleared.
