---
title: Calendar
summary: Link Google accounts, choose which calendars count as busy, set working hours, and use the calendar views.
audience: [member]
paths: [/calendar, /settings/connections]
keywords: [google calendar, busy, availability, working hours, buffer, views, month, week, day, agenda, link account, main calendar, search, find event]
questions: ["How do I link my Google account?","Which calendars count as busy and how do I choose?","How do I set my working hours?"]
---

The [Calendar](/calendar) shows your Google calendars, DALI OS meetings and (if you turn it on) the hours you logged, in one place. DALI OS also reads your Google calendars to work out when you are free, so other people can find a time that works for you.

## Link a Google account

1. Open [Calendar](/calendar) and click the gear button (**Calendar settings**).
2. In the **Calendars** section, click **Add account**.
3. Sign in on Google and allow access. You come back to DALI OS.

You can also add an account from [Settings, Connections](/settings/connections) under **Google Calendar**. You can link more than one account, for example a personal one and a Dartmouth one.

If an account shows a sync error with a **Reconnect** link, click it and allow the Calendar permission on Google.

To remove an account, click the trash icon next to it and confirm **Disconnect**. DALI OS stops using that account for scheduling and availability. Events already on Google stay on Google.

## Choose which calendars count

Each linked account lists its calendars with three columns:

- **Main**: the star marks the calendar where new events you create in DALI OS are saved. Only a calendar you can write to can be your main calendar. Calendars marked read-only cannot.
- **Show**: whether the calendar is drawn on your grid. This is a display choice kept in your browser, so it does not change your availability.
- **Availability**: whether events on the calendar make you busy. Turn this on for calendars you actually attend, such as your primary calendar. Turn it off for calendars you only follow, such as holidays or sports schedules.

Only some events make you busy. Timed events count. All-day events, events you marked **Free** in Google, cancelled events and events you declined do not.

To make a new Google calendar, type a name in the **New calendar** box under an account and click **Add**. Use the icons on a calendar's row to rename or delete one you made. If the shared lab calendar is not on any of your accounts, the settings offer to add it so you can subscribe to it.

## Working hours and buffers

In **Calendar settings**, open **Working hours** and switch on **Working hours enabled**. Set the hours you are bookable on each day. Use **Add segment** to add more than one block in a day, for example a morning and an afternoon. When you change a day's times, places or segments, choose **Save** next to that day, or **Cancel** to go back. Segments in one day can't overlap. Turning a day on or off saves right away. A day you leave off shows as **Unavailable**. The reset button puts the hours back to the defaults. Hours use your saved time zone.

Your free time is your working hours minus your busy events. If working hours are off, you count as free any time you are not busy. DALI OS pads 15 minutes on each side of every busy event, so nobody is booked straight up against one. There is no setting for the buffer in the app today.

The **Classes** section lists your classes this term so nobody books over them. Type a course in the search box, for example COSC 52, and choose **Add** next to your section. DALI OS fills in the title, meeting times and rooms, and adds the class to the calendar shown under **Classes go to**. Open a section with the arrow to see its description and times first. The timetable does not show how full a class is.

The X-hour is added with the class unless you untick it in the section's details. Each class in your list has an **X-hour** checkbox, so you can add or remove the X-hour later without touching the class itself. On Google the X-hour is its own event, named like "COSC 52 · X-hour".

If your class isn't in the timetable, or Dartmouth lists it with no set time, choose **Add it yourself** and pick a period or a custom day and time. Removing a class deletes its events from your Google calendar, including any notes you added to them there.

When Dartmouth changes the time or room of a class you added, you get a notification and the class shows a notice in **Classes**. Choose **Update calendar** to match Dartmouth, or **Keep mine** to leave your version alone. You hear about the next change after that. Both buttons also work right on the notification.

A week before a term starts, three days before, and on the first day of classes, DALI OS reminds you to add your classes until you do. If you're off that term, choose **Not taking classes this term** on the reminder, or **I'm not taking classes** in **Classes**, to stop the reminders. You can undo it from the same place.

## What DALI OS writes to Google

- Events you create with **Add event** are saved to your main calendar.
- Meetings you schedule are saved to the calendar you pick under **Send invite from**, and the guests get a Google invite. Adding a Google Meet link puts it on that event. If an event you can edit has no video link, open it and click **Add Google Meet**.
- Changes you make to an event you can edit, and deleting it, are sent to Google.
- Your **Going**, **Maybe** or **Can't make it** answers on events are sent to Google.
- **Track in DALI OS** (on a Google event that is not yet a DALI OS meeting) does not change the Google event. It gives the event a DALI OS meeting page for notes and attendance. You can track an event you are on, and Core can track any event. **Stop tracking** removes that, and the Google event stays on everyone's calendar. Tracking the same event again re-opens the meeting you stopped, with its notes and history. Tracking one occurrence of a repeating Google event tracks the whole series, so every week gets its reminders and notes. Dates the organizer removed from the series show as cancelled. Repeating events that are all-day, use extra dates, or are not on Eastern time are still tracked one occurrence at a time.
- **Editing a tracked event.** You can edit a tracked event from DALI OS only if your own linked Google account can edit it in Google: you are its organizer, it lets guests modify the event and you are a guest, or you have edit access to the calendar it is on. If you can, the edit form says **Changes save to Google Calendar**, and every change (time, title, description, location, guests, rooms, dragging it on the grid, and deleting one occurrence, this and following, or all) is written to Google first. If Google refuses, nothing changes in DALI OS. If you can't, nothing on the event is editable, rooms included, and the form says where it comes from: the shared lab calendar, the organizer's Google Calendar (ask them to change it), or another Google Calendar. **Cancel event** on the Attendance page follows the same rule: if you can edit the event in Google, it cancels in Google (one date, this and following, or all) and **Stop tracking** is a separate choice; if you can't, only **Stop tracking** is offered. **Stop tracking** is always available. Editing a tracked event never sends a DALI OS invite. Google emails guests about the change.
- **Changing the time of a repeating meeting.** A change to the time, length or repeat of a whole series made in DALI OS starts a new series at the next date. Earlier dates keep their time, notes, attendance and hours, and the page links to the new series. The same split is made in Google Calendar. If the series has not started yet, it is changed in place.
- **Changes made in Google.** DALI OS reads the Google event and follows it. On the meeting page, a line under the time says what came in and when, for example **Time updated from Google Calendar 2h ago**. When a series moves to a new day or time, the old weeks keep their notes and the page links to the new series (**Open series** and **Earlier weeks**). If the organizer joins a split series back together in Google, DALI OS folds the new series back into the original one and keeps all notes.
- **Can't reach Google.** If DALI OS can't read a meeting's Google event several times in a row, the organizer sees a note on the meeting page (Core sees it for shared lab calendar events). If your own Google account needs to be signed in again, the note has a **Reconnect Google** link.
- **May have been deleted in Google.** If DALI OS can't confirm that a meeting still exists in Google, it leaves the meeting as it is and the organizer sees **Keep meeting** and **Cancel in DALI OS**. **Keep meeting** hides the note until DALI OS sees something new. **Cancel in DALI OS** marks the meeting cancelled here, keeps its notes, and sends no emails and changes nothing in Google.

DALI OS does not edit events on calendars you cannot write to.

## Views and buttons

- **Month**, **Week**, **Day** and **Agenda** switch the view. They sit above the small month, or above the grid on a phone or tablet.
- **Today**, the arrows and the small month move you through dates.
- The **Calendar** and **Timesheet** tabs switch the grid between your events and your logged hours. On **Timesheet**, in the Week or Day view, the main button reads **Log hours**.
- **Add event** creates an event. Add guests and it becomes a meeting. See [Meetings](/help/articles/meetings).
- On a phone or tablet, swipe the grid to scroll. To start an event at a time, press and hold that spot on the grid, then drag to set its length.
- The [Rooms](/calendar/rooms) tab shows every room for one day and is where you book one.
- The magnifying glass (**Search events**), or the **/** key, finds events by title. DALI OS meetings you were invited to are searched across all dates. Google events are searched two weeks either side of the dates you are viewing; click **Search all Google calendars** to look further. Click a result to open that day.
- Click any event to see its details, answer an invite, propose a new time, edit it or delete it.
- Shaded bands on the Week and Day views are your working hours.
- If you delete a repeating event, you choose **This event**, **This & following** or **All events**.
