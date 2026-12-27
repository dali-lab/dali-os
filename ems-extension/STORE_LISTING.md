# Chrome Web Store listing

Copy these into the Web Store Developer Dashboard. Publish from the same DALI publisher account as the JobX extension, with 2-step verification on.

## Build

```
npm run package:store   # dist/ems-extension-<version>-store.zip
```

The store zip only has access to EMS and production DALI OS (no staging or localhost), and the toolbar popup hides the server picker. Bump `version` in `manifest.json` before each upload; the Web Store rejects a version that isn't higher than the published one. Review the code changes since the last upload first: Chrome pushes every upload to every installed copy.

## Store listing

- **Name:** DALI OS → EMS Room Booking
- **Summary:** Books Dartmouth EMS rooms for every session of a DALI OS course, then saves the rooms back to DALI OS.
- **Description:**

  For DALI Core at Dartmouth. On EMS's Create A Reservation page, click Book rooms from DALI OS, pick a course, and the extension finds rooms that are free for its sessions. Review the suggested rooms and the reservation details, then click Create reservation. The EMS reservation number and rooms are saved to the course in DALI OS.

  Dry run is on by default: it shows the request it would send to EMS without booking anything. Requires a DALI OS Core account and a Dartmouth EMS account.

- **Category:** Productivity
- **Language:** English
- **Icon:** `icons/icon128.png`
- **Screenshots:** 1280×800: the room cards panel, and the review screen with personal details removed.

## Distribution

- **Visibility:** Unlisted
- **Regions:** All regions

## Privacy practices

- **Single purpose:** Book Dartmouth EMS rooms for the sessions of a DALI OS course and save the bookings to DALI OS.
- **Permission justifications:**
  - `storage`: keeps the dry run setting, a phone number the user types once, and a booking that couldn't be saved to DALI OS yet, so it can retry.
  - Host `https://dartmouth.emscloudservice.com/*`: runs the booking panel on Dartmouth's EMS site and sends EMS's own room search, cart check and reservation requests with the user's EMS sign-in.
  - Host `https://os.dali.dartmouth.edu/*`: reads the user's courses and contact details from DALI OS and saves the booked rooms, with the user's DALI OS sign-in.
- **Remote code:** No, I am not using remote code.
- **Data usage:** collects **Personally identifiable information** (name, email, phone, used to fill in the EMS reservation) and **Authentication information** is *not* collected (it uses the browser's existing sign-ins and stores no passwords or tokens). Check all three certifications: not sold to third parties, not used for unrelated purposes, not used for creditworthiness or lending.
- **Privacy policy URL:** https://os.dali.dartmouth.edu/privacy#ems-extension

## After it's approved

Add the store link to the "Install the extension" section of `dali-api/app/help/articles/ems-booking-extension.md`.
