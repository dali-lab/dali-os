---
title: Attendance
summary: See who was at the meetings you are invited to, check in yourself, tell the organizer you can’t make it, and mark people here, absent or excused.
paths: [/attendance, /calendar/meeting/:id, /calendar/check-in/:id, /calendar/scan/:meetingId]
keywords: [attendance, check in, check-in, self check-in, qr code, scan, wallet pass, here, present, absent, excused, late, optional, can't make it, reason, absence note, marked absent, roster]
questions: ["How do I check in to a meeting?","What do I do if I can’t make a meeting?","Why was I marked absent?"]
---

Attendance tracks who came to each meeting or event. Every meeting that tracks attendance keeps a list of everyone invited, and each person on it is **Here**, **Absent**, **Excused** or **Not marked**. The [Attendance](/attendance) page, under Lab in the sidebar, collects those lists in one place. Alumni do not see it.

## What each status means

- **Here**: you came. If you arrived more than 10 minutes after the start, you also get a **Late** tag. Late is part of Here, not a separate status.
- **Absent**: you weren’t there.
- **Excused**: you couldn’t come and the organizer knew. An excused person isn’t counted against the meeting.
- **Not marked**: nobody has recorded anything for you yet.

The organizer can make a guest optional when editing the meeting: under **Optional guests**, switch on the toggle next to their name. This isn’t offered when you first create a meeting. Optional guests are listed in their own section. They aren’t expected, so they don’t count toward the total, and they get no attendance reminders. If an optional guest comes, they count as here like anyone else.

The count on each meeting reads **X of Y here**. Y is everyone invited, minus people who are excused or optional, plus optional guests who came.

## Who sees what

Everyone invited to a meeting can see each person’s status, the Late tag and the reason given for an absence or excuse.

Times are more private. You always see your own check-in and arrival time. Only the organizer, P3 mentors on the meeting’s project this term, and Core see other people’s times. Other project members can still mark attendance, but they see statuses only. The panel says this at the bottom: "Only the organizer, project mentors and Core see other people’s times."

Hover over a name to see more: their status, when they arrived if they were late, the reason, how it was recorded (checked in, pass scanned, marked by someone, or marked absent when check-in closed), whether it was marked after the meeting, and the last change with who made it and when. Times in that card follow the same rule.

## What the Attendance page shows

The page lists events you organize or are invited to. Core members see the same list as everyone else, not every event in the lab. Events are split into **Happening now**, **Upcoming** and **Past**, and older ones load as you scroll to the bottom.

- Search by event, organizer, project or attendee name. Use the sort menu to order the names inside each list.
- Each card shows the event name, date, organizer and **X of Y here**, with how many are absent, excused, waiting on a **Can’t make it** request, or optional. An event that hasn’t started shows how many people are invited.
- Click a card to open its lists: **Here**, **Can’t make it**, **Marked absent at close** (self check-in only), **Absent**, **Excused**, **Not marked** and **Optional**. Before an event starts, it lists who is invited instead.
- A past meeting with self check-in off that still has people unmarked two days after it ended shows **Attendance not taken**, so Core can follow up. Nobody is marked absent because an organizer forgot.
- The clipboard button (**Open meeting**) opens the meeting page.
- Organizers and Core also get **Event options**, with **Edit event** and **Cancel event**. Cancelling removes the event for everyone invited and can't be undone. On a repeating event it cancels only that date.

## Check yourself in

If the organizer turned on self check-in, the meeting page and its check-in link show a **Check in** button. Click it and you are marked here. It reads **Checked in** afterward.

Self check-in works from 15 minutes before the meeting starts until 15 minutes after it ends. Before that, the card says when check-in opens. After it, the card says check-in closed and there is no button. Organizers and Core still see the QR code and PDF so they can print it ahead, but the link is hidden once check-in closes. If you were not invited, there is nothing to check in to. Organizers, Core and project members can mark people or scan passes at any time.

Organizers, Core and project members see a QR code instead of, or as well as, the button. They can open it fullscreen to show a room, open the link, or use **Download PDF** to print it. People scan the code with their phone and check in.

To turn self check-in on for an existing meeting, open the meeting page and click **Turn on self check-in**. You need to be the organizer or Core, and also Core, Admin or an instructor. It only applies to dates whose check-in window opens after you turn it on, so nobody is marked absent for a past date.

To turn it off, click **Turn off self check-in**. The organizer and Core can do this. Check-ins already recorded stay, and so do people added by a pass scan. The QR code and check-in link stop working, and if the door iPads are scanning for that meeting, they stop.

## If you didn’t check in

With self check-in on, the list closes when the check-in window ends, 15 minutes after the meeting. Anyone invited who neither checked in nor had their pass scanned is marked **Absent** then. This also applies to the organizer. Excused and optional guests, and anyone with a **Can’t make it** request still waiting on the organizer, are left alone.

If that happens to you, you get one notice, by default in the app, as a Slack DM and in your email digest: "You were marked absent from" the meeting, with who to tell and by when, such as "If you were there, tell Ada Lovelace by Dec 24." The organizer gets a summary with the people marked absent and a **Marked absent at close** list on the meeting page, where they can change anyone who was really there (a dead phone, a forgotten scan) and add a reason.

With self check-in off, you get the same notice the morning after the meeting if a marker set you **Absent**. You don’t get a notice for **Excused** or **Not marked**, or if someone changed you back to **Here** before it went out. If your status changes after the notice, you don’t get another one; your row on [Attendance](/attendance) shows the change.

## Tell the organizer you can’t make it

Before a meeting starts, open it and click **Can’t make it**. Add a reason; it’s required. Your request shows as pending until the organizer decides, and you can withdraw it while it’s pending.

The organizer, or Core, approves or declines it from the meeting page. If they approve it, you’re **Excused** and your reason shows next to your name. If they decline it after the meeting has started, you’re marked **Absent**. You get a notification either way. If a request is still waiting 48 hours after the meeting ends, the organizer gets one reminder; after that it shows as not marked.

## Mark attendance

The organizer, Core and project members can mark attendance from the meeting page or the attendance panel on the meeting’s note. Open the meeting from Calendar or from the clipboard button on [Attendance](/attendance). On a meeting's note or whiteboard, the **Attendance** button in the meeting strip shows how many people came out of how many were expected.

Click a person’s status to change it: **Here**, **Here, late**, **Absent** or **Excused**, or **Add reason**. A few rules:

- During the meeting, marking someone **Here** more than 10 minutes after the start marks them late, with now as their arrival time. You can switch it back to on time.
- After the meeting has ended, choosing **Here** asks whether they were on time or late. Late asks when they arrived. The row then says who marked it after the meeting, such as "Riley P. marked this after the meeting". Everyone invited sees this.
- Marking someone **Absent** after they checked in asks you to confirm first.
- If someone else changed the same person a moment ago, you see who and what instead of overwriting it, such as "Ava B. was just marked Here by Ada L."

When self check-in is off, the organizer gets a prompt about five minutes into the meeting while the note is open: "Who made it?" Tap the people who are here, or use **Mark everyone here**, which marks everyone on time. If the organizer doesn’t have the note open, a P3 mentor on the project, then anyone else who can mark, gets the prompt instead. Only one person gets it. If people are still unmarked when the meeting ends, the organizer gets a reminder, and another the next morning.

You can also scan wallet passes:

- **Scan passes** on the meeting page, or in the attendance prompt for project meetings, uses your device's camera. Each scan marks that member here, with Late if they arrived more than 10 minutes after the start.
- **Enable attendance tracking from iPad** turns every door display into a pass scanner for that event. Only the organizer and Core see it. The page shows **Scanning on iPads** while it is on, and the iPads also show a live check-in count. Only one event can use the iPads at a time. Use **Switch iPads to this event** to take them over, and **Stop attendance tracking from iPad** to end it. See [Rooms](/help/articles/rooms).

Scanning needs wallet passes to be turned on for the lab. Only people who were invited can be marked. The exception is a self check-in event, where scanning any DALI member's wallet pass adds them.

## Changing attendance later

Anyone who can mark attendance can change it for 7 days after the meeting ends: the status, Late, the arrival time and the reason, and decisions on **Can’t make it** requests. Before then, the change box says when the window closes, such as "You can change this until Dec 24, 8:30 PM." Changing a mark asks for a reason, which is kept in the history.

After 7 days, only Core and Admin can change it. The row says "Changes closed Dec 24. Core can still change this." Nothing is hidden: the hover card shows the same details to the same people as before.

## How attendance counts toward your hours

Being marked **Here** adds a time entry of the meeting's length to your timesheet. If you were late, the entry starts at your arrival time. Clearing Late moves it back to the meeting’s start. Changing you from Here to something else keeps the entry, so hours already logged stay on your timesheet. A repeating meeting keeps a separate list for each date.

## What you see as an attendee

If you are invited and can’t mark attendance, the meeting page and note show every person’s status and reason, your own times, and **Can’t make it** before the meeting starts.
