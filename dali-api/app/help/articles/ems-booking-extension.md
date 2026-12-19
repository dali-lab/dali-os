---
title: Booking EMS rooms with the extension
summary: Install the DALI OS EMS Room Booking extension for Chrome and use it to book Dartmouth EMS rooms for every session of a course.
audience: [core]
keywords: [ems, room, booking, reservation, extension, chrome, install, download, update, dartmouth rooms]
questions: ["How do I install the EMS booking extension?","How do I update the EMS booking extension?","How do I book EMS rooms for a course?"]
---

The DALI OS EMS Room Booking extension books Dartmouth EMS rooms for every session of a course at once, then saves the rooms to DALI OS. Only Core can use it.

## Install the extension

1. On any course's Manage page, open **Sessions**, click **Room bookings**, then **Download the extension** at the bottom. You can also [download it here](/api/ems/extension.zip).
2. Unzip it into a folder you'll keep, such as Documents/dali-ems-extension. Chrome loads the extension from that folder, so don't delete it.
3. In Chrome, go to `chrome://extensions` and turn on **Developer mode** at the top right.
4. Click **Load unpacked** and pick the folder.
5. Sign in to DALI OS in the same Chrome profile.

## Update the extension

The extension doesn't update on its own. When the Edu lead says there's a new version:

1. Download the extension again and unzip it over the same folder, replacing the old files.
2. In `chrome://extensions`, click the reload button on **DALI OS → EMS Room Booking**.

Your settings stay as they were.

## Book rooms for a course

1. On the course's Manage page, open **Sessions**, click **Room bookings**, then **Book rooms in EMS**. You can also go to EMS's Create A Reservation page yourself.
2. Pick a template in EMS.
3. Click **Book rooms from DALI OS** at the bottom right and choose the course.
4. Check the suggested rooms, change them if you like, and click **Add sessions to cart**.
5. Review the reservation details and click **Create reservation**.

The sessions then show as booked in **Room bookings**, and each session's location changes to the EMS room.

## Dry run

The extension starts with dry run on. It shows the request it would send to EMS without booking anything. To book for real, click the extension's icon in the Chrome toolbar and turn off **Dry run**.

## Signed out

If the panel asks you to sign in to DALI OS, sign in in another tab and reopen the panel. EMS signs you out after 20 minutes without activity. If the panel says your EMS session expired, refresh the EMS page and sign in again.

## What it does with your data

The extension only talks to EMS and DALI OS. It uses your existing sign-ins and never stores your passwords. See the [privacy policy](/privacy#ems-extension) for what it reads and saves.
