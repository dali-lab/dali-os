---
title: Project progress, sprints and the board
summary: Plan and track work on the Progress tab with Tasks and Plan views, the Board, List, Timeline and Outline layouts, sprints, deadlines and the story panel.
paths: [/projects/:id, /core]
keywords: [progress, tasks, plan, outline, board, list, timeline, milestone, checklist, sprint, sprints, rollover, carried over, deadline, story, epic, filter, display, new task, bulk edit, sprint settings, wrap up]
questions: ["How do sprints work on the Progress tab?","What happens to unfinished tasks at the end of a sprint?","How do I switch between Tasks, Plan and their layouts?"]
---

The **Progress** tab is where a project team plans and tracks its work. It has two views. **Tasks** shows the work, as a **Board** or a **List**, one sprint at a time. **Plan** shows epics and stories, as a **Timeline** or an **Outline**, one term at a time. Pick Tasks or Plan, then its layout beside it, on the right of the toolbar. Each side remembers the layout you used last, so clicking **Tasks** or **Plan** takes you back to it. The layout you pick stays in the page link, so you can share it.

The toolbar is the same on every layout: the sprint or term, then **Filter**, then **Display** and the layout switch on the right. **New task** is at the end of the tabs, or of the toolbar on a page with no tabs. The Core taskboard on [Core](/core) and the alumni outreach board have no Plan, so they show only Board and List. The [Education taskboard](/education/taskboard) has Tasks and Plan, with offerings and due dates in place of sprints, and its Plan is the offering timeline.

If your Progress tab still shows **Board**, **List** and **Timeline** in a single switch, the Plan layouts are not turned on for you yet. Everything below about those three works the same way.

## How project work is organized

Work is planned in four levels. An **epic** is a large piece of work, a **story** sits inside an epic, and **tasks** attach to stories. Each task is planned in a **sprint**, the week it is due to land in. A task moves through these statuses:

- **Backlog**: not planned yet, so it has no sprint or deadline.
- **To do**: planned in a sprint.
- **In progress**: someone is working on it.
- **In review**: the work is finished and waiting for another person to check it. Mentors review this work, and mentees are encouraged to review each other's.
- **Done**: finished. A task you drop moves to **Cancelled** instead.

Done and Cancelled tasks leave the board when they are archived. See [Tasks and the project board](/help/articles/tasks).

## Sprints

A sprint is the span of time a task is planned in, usually one week. Sprints are numbered from the start of the term. You do not create them.

- Use the arrows next to the sprint name to move between sprints. **Go to current sprint** jumps back.
- On the List layout, **All sprints** shows every task on the board instead of one sprint. The Board always shows one sprint.
- Open the sprint name to change when a new sprint starts: **Every Monday**, **Every week on** a weekday you choose, or **The day after a meeting** that repeats. If you can edit the project, the change applies to open tasks right away.

## Unfinished tasks move on

When a sprint ends, tasks that are not done move into the next sprint and show where they came from, such as **From sprint 5**, with a count after it when they have moved more than once. The Board and the List say it the same way. Tasks that are done stay in the sprint they finished in. A project that does not run next term keeps its tasks in the last sprint of the term.

After a sprint ends, the Board shows a summary of how many tasks were done and how many moved. **Review moved tasks** lists them, and you can **Split** a task into a continued copy and finish the original, or send it **To backlog**. Dismiss the summary when you are done with it.

## Deadlines

A task planned in a sprint is due on the last day of that sprint by default, or on the meeting day when the sprint starts after a meeting. A task that keeps this default moves its deadline with the sprint. If you pick another date, the task keeps it.

The deadline menu suggests the end of this sprint, the end of the next sprint, the day before the next lab milestone and the end of the term. You can also type a date such as "Fri", "Nov 5" or "in 2 weeks". Tasks in the Backlog have no deadline.

## Board

The Board has a column for each status, and a Backlog list beside it for tasks that are not planned yet. Drag a card to change its status, or to put a Backlog task into the sprint you are viewing. Choose **Add task** at the bottom of a column to open the new task dialog with that column filled in. Lab milestones that fall in the sprint show in a banner above the columns.

When you move an unassigned task to **In progress**, it is assigned to you and a message offers **Undo**. Planning moves, such as Backlog to To do, assign nobody.

## List

The List layout is a flat table of tasks that you sort by clicking a column heading. Tick the boxes to select tasks, then use the bar that appears to change their status, sprint, deadline, owner or story together, or to send them to the backlog. **End of their sprint** gives each task the default deadline of its own sprint.

## Timeline

The Timeline shows epics and their stories across the term. Use the arrows next to the term to move between terms, or open the term name and pick **All terms** to see every term the project ran. Use **Zoom in** and **Zoom out** beside the week names to make the weeks wider or narrower. Your choice is remembered for that project on this browser. Epics with no weeks yet sit at the bottom in a **Not scheduled** group. Drag the edge of an epic to change its dates if you are on the team. **Filter** and **Display** work here too, and **Display** can open every epic's stories and hide milestones. It is not available on the Core taskboard.

## Outline

The Outline is the same epics and stories as a table, with priority, status, sprints, tasks done and owner. Use the term arrows to pick a term. **Display** turns columns on and off and shows archived epics and stories.

Lab milestones Core set for your project sit in a row above the epics, each with a circle and its deadline if it has one. When Core gives a milestone a checklist, select the milestone to see it and tick each item as your team finishes it. The circle turns into a green check mark once every item is ticked. Ticks belong to your project only. Anyone on the team, and Core, can tick items.

## Stories and epics

Select a story or an epic to open its panel beside the page. Stories keep notes, a checklist and comments. A story or epic shows a status worked out from its tasks. Anyone who can edit the project can set the status by hand, and **From its tasks** goes back to the worked-out one. Use **Blocked by** to pick the epics an epic waits on, or the stories in the same epic a story waits on. **Blocks** lists the ones waiting on it, and selecting any of them opens it. Selecting a task opens the same kind of panel, and every field saves as you change it.

To add a story or an epic, open the arrow beside **New task**, or press Shift+S or Shift+E. **Create & add story** saves the epic and opens a new story in it. **Create & add task** saves the story and opens a new task in it. The shortcut for both is Cmd+Shift+Enter on a Mac and Ctrl+Shift+Enter elsewhere.

## Filter and Display

**Filter** narrows what the Board and List show: owner, story, due (**Overdue**) and dependencies. Under **Dependencies**, pick **Blocked** to see work that is waiting on something that isn't done, or **Blocking** to see work other open work is waiting on. What is on shows as a chip beside the button. Remove one with its **x**, or remove them all with **Clear**.

**Display** changes the layout. On the Board it sets what the columns group by (status, story or owner), which card details show, whether empty groups show, and **Show done**. On the List it chooses the columns, including **Blocked by**, which names what each task is waiting on. Your Display choices are remembered for you on that board.

## Blocked work

A task, story or epic shows a red **Blocked by** mark while anything it depends on isn't Done or Cancelled. With several, the mark names the first and adds a count, like **Blocked by Map tile caching +1**. Hover the mark to see each one and its status. The mark shows on Board cards, List rows, Plan list rows and, as a small icon, on Timeline rows. Once everything it waits on is done, the mark goes away.

On the Timeline, an arrow runs from the end of the work something waits on to the start of the work that waits on it, for epics and for stories inside an open epic. A grey arrow means the dates work. A dashed amber arrow means the dependent work starts before the other ends. Hover it to see the two dates and how many tasks are left.

## Add a task

Press **C** anywhere in the app, or choose **New task**, to open the new task dialog. Only the title is required. The dialog fills in the sprint, parent and owner from where you started, and you can change them. Turn on **Create more tasks** to keep the dialog open for the next task. To add a picture, drag an image onto the description, here or in an open task. Away from a board, it first asks where the task goes: the Core or Education taskboard if you can use them, or a project.
