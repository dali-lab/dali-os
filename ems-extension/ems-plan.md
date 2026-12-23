# DALI OS EMS booking extension: build plan

Dec 11, 2026 · @Joyce

## Goal and scope

On the EMS reservation page, an Edu lead clicks the DALI OS button, picks a mini-series, reviews the recommended rooms, and books every session in one EMS reservation. The extension calls EMS's internal JSON API from the page using the lead's own session, then saves the reservation ID back to DALI OS.

**In scope for v1**

- Admin-only tool, desktop Chrome (and other Chromium browsers)
- Event source : EDU mini-series sessions  and workshop&#32;
- Room search with filters (time, headcount, building, AV)
- Single and batch booking (a whole mini-series at once)
- Writing the EMS reservation ID and summary link back to each booked session in DALI OS

**Out of scope for v1**

- Editing or cancelling EMS bookings from DALI OS (do it in EMS for now)
- Firefox, Safari, mobile
- Non-admin users booking rooms

## Architecture overview

The extension lives on the EMS page. Its content script runs on the EMS origin, so it calls EMS's internal JSON API (`ServerApi.aspx`) as you, with your session cookie and the page's CSRF token. A small background worker makes the DALI OS calls with your DALI cookie. DALI OS gets no UI changes.

```
EMS page -- content script --(same origin)--> EMS ServerApi.aspx
                 |
                 +-- background worker --(your DALI cookie)--> DALI OS API
```

1. On the EMS Create A Reservation page, click the floating **Book rooms from DALI OS** button.
2. Pick a mini-series. The background worker fetches its sessions from DALI OS.
3. The content script runs one `GetAvailabilityList` per time slot, and `plan.js` picks a room for each session.
4. You review and adjust, then click **Book**: one `AddToCartCheck` per slot and room, then one `SaveReservation` for everything.
5. The reservation ID goes back to DALI OS on every booked session.

No passwords or cookies are stored. If the EMS or DALI OS login has expired, the extension says so and links to sign in.

## Data model and API

DALI OS sends one `BookingRequest` per session:

```ts
type BookingRequest = {
  sessionId: string;
  title: string;        // mini-series title
  date: string;         // YYYY-MM-DD
  start: string;        // HH:mm, local time
  end: string;
  headcount: number;
  emsReservationId?: number | null; // set = already booked, skip it
  emsApprovalStatus?: "confirmed" | "pending" | "denied" | null;
};
```

There's no group model. The extension groups sessions by time slot (start + end) only to batch EMS calls, and never stores the groups. Workshops can use the same shape later.

**DALI OS changes (admin only, additive only once the extension depends on them)**

- Two nullable fields on sessions: `emsReservationId` and `emsSummaryLink`.
- `GET /api/series/booking-list` returns current series with session counts, for the picker.
- `GET /api/series/:id/booking-info` returns the title, headcount and `BookingRequest[]`.
- `PATCH /api/series/:id/sessions/booking` takes `{ sessionIds, emsReservationId, emsSummaryLink }` after a save.

**Reserve vs request rooms**

EMS has two kinds of rooms: ones you can **reserve** (guaranteed on save) and ones you can only **request** (pending until an EMS admin approves). The search result's `RecordType` tells them apart, most likely `1` = reserve and `2` = request (to confirm in EMS).

So sessions get one more nullable field, `emsApprovalStatus`, tracked per session since one reservation can mix both kinds of rooms:

| Value | When |
| --- | --- |
| `null` | Not booked yet |
| `confirmed` | Booked in a reserve room, or a request that got approved |
| `pending` | Booked in a request room, waiting on EMS approval |
| `denied` | EMS rejected the request; the session needs a new room |

- The extension sets it at save time from each room's `RecordType` and PATCHes it with the reservation ID.
- For v1, an admin flips `pending` to `confirmed` or `denied` by hand in DALI OS when the EMS approval email arrives. Syncing it from EMS automatically can come later.
- In the modal, request rooms get a **Needs approval** tag, and `plan.js` prefers reserve rooms when two rooms are otherwise equal.

## Build phases

Each phase ends with something that works on its own, so you can stop or demo at any point.

### Phase 0: Investigate EMS (done Dec 11)

- [x] Book by hand with DevTools open. EMS uses JSON page methods, not form posts
- [x] Capture search, cart check and save payloads and responses (see the EMS endpoints tab)
- [x] Find the CSRF token (`#deaCSRFToken`)
- [x] Confirm one reservation can hold many dates and mixed times
- [ ] Email EMS admins / ITC: heads-up about the extension, and ask about a sandbox

### Phase 1: DALI OS backend (built Dec 13)

Built to take more sources than education (calendar events next). Each source plugs into `app/ems/registry.server.ts`; education is the first (`app/ems/sources/education.server.ts`).

- [x] `EmsBooking` table (migration `20261213120000_ems_booking`): reservation ID, summary link, EMS room ID and name, approval status, who booked it. One row per session, linked by `educationSessionId`; a new source adds its own link column.
- [x] `GET /api/ems/sources/education`: offerings (Draft or Published) with upcoming sessions, plus `me` (name, email, phone) for the Reservation Details autofill
- [x] `GET /api/ems/sources/education/:offeringId`: title, headcount (the offering's capacity) and `BookingRequest[]`
- [x] `PATCH /api/ems/sources/education/:offeringId/bookings`: `{ emsReservationId, emsSummaryLink, sessions: [{ sessionId, emsRoomId, roomName, approvalStatus }] }`. Skips sessions already booked, rebooks denied ones, and sets each session's location to the room (calendar invites follow).
- [x] Core and Admin only on all three, with tests for every response and rejection
- [x] Approval status (`confirmed` / `pending` / `denied`): tag on the manage page's Sessions list, which Core can change by hand

`BookingRequest` as built also carries `emsSummaryLink`, `emsRoomId` and `roomName`, so the map can show which room a booked session is in.

### Phase 2: Extension skeleton (built Dec 13)

- [x] `manifest.json` (MV3): content script on the EMS origin, host permissions for production, staging and localhost DALI OS
- [x] `lib/dali.js`: the three DALI calls in the background worker. The server (Production, Staging or Local) is picked in the toolbar popup.
- [x] Messaging between the content script and the background worker (`ems:dali` with `list`, `get`, `save`)
- [x] Floating button on the Create A Reservation page that opens the panel (closed Shadow DOM). The panel already loads courses and sessions with their booking status, and handles signed out, errors and nothing to book.
- [x] `daliDev` in the worker console for testing the save call before Phase 5

### Phase 3: EMS adapter (read only, built Dec 13)

- [x] `lib/ems.js`: one `call(method, body)` helper that adds the headers and CSRF token and parses `d`
- [x] Template settings come from the page globals on `RoomRequest.aspx` (`templateRules`, `groups`, `roomRequestModel.templateId()`), copied by `lib/page-context.js` and parsed by `parseTemplateRules`; never hardcoded. No template picked shows "Pick a template in EMS first".
- [x] Template limits: sessions outside `FirstAllowedBookingDate` to `LastAllowedBookingDate` aren't searched; a warning when sessions exceed `MaxBookings`. Building filter from `Facilities`.
- [x] `RecordType` confirmed from EMS's code: 1 = Reserve (confirmed), 2 = Request (pending). `approvalStatusFor()` maps it for Phase 5.
- [ ] **To confirm on real EMS:** the search works with these settings
- [x] `searchSlot(slot)`: one `GetAvailabilityList` per time slot with all its dates, parsed into rooms with free and busy dates, needs-approval (`RecordType` 2), setup type, alerts and fees
- [x] Session check: a missing token, a redirect, an HTML page or a 401 shows "EMS session expired, refresh the EMS page and sign in" (EMS signs out after 20 minutes idle)
- [x] Past sessions are left out of searches and marked Past; DALI's "to book" count only counts upcoming sessions

### Phase 4: Recommendation and modal

- [x] `lib/plan.js` (pure, unit tested): rank rooms by sessions covered, start with the top room (never a fee room), each session goes to the first picked room free for it, suggest rooms for the leftover sessions; `cartGroups` (same room and time = one cart step with Recurrence, one per session without); `detectPattern` (usual weekday and time, plus exceptions)
- [x] Panel, following the "3a · Room cards pick, then fill the rest" design: series picker, headcount and building filters applied to results already pulled from EMS, "N to book" and the pattern, **Your rooms** cards with sessions covered, cards for rooms that fill the rest (or to swap in), and a disabled **Add N sessions to cart** until Phase 5
- [x] Request rooms are tagged **needs approval** and ranked after reserve rooms

### Phase 5: Booking (write)

The extension sends the same two calls the EMS page sends, and the person reviews everything in the panel before clicking **Create reservation** (decided Dec 14 instead of filling EMS's own on-page cart and form, which nobody has captured and which would break when EMS changes its page).

- [x] **Add N sessions to cart**: one `AddToCartCheck` per cart step (room + time, all its dates); shows each step as ready or not available with EMS's messages and holidays
- [x] Review: Reservation Details filled in and editable (event name from the mini-series, Event Type Lecture (or Conference if the template has no Lecture), group matching your name, contact name, phone and email from DALI OS or a phone saved once), with source tags; the template's required fields are checked
- [x] **Create reservation**: one `SaveReservation` built from the cart checks' `cartBookings`; reads the reservation ID and summary link, and shows EMS's conflict and email or calendar warnings
- [x] Save back to DALI OS (PATCH bookings); if it fails, the extension keeps it and retries the next time it opens
- [x] Dry run (on by default, toolbar popup): builds the exact `SaveReservation` request and shows it without sending
- [x] Real booking for any cart in one reservation: Random recurrence for one room at one time on several dates, EMS's no-recurrence default for everything else (captured Dec 18)
- [x] One real booking (Dec 14: two sessions, one room, saved to DALI OS as Confirmed with the summary link)
- [ ] Room taken since the search: offer the next best room for those dates, and **Retry failed**
- [x] **Room bookings** pop-up on the Sessions tab: every session's room, status and EMS link, with a pending count on the button. Its **Book rooms in EMS** (Core, while an upcoming session needs a room) links to `/web/RoomRequest.aspx`; you pick a template there, open the panel and choose the course
- [x] **Remove booking** in the session's EMS tag menu (Core): deletes the booking in DALI OS only and clears the location if it's still the EMS room. Cancelling in EMS stays manual

### Phase 6: Ship to admins

- [ ] Share the zip with the Edu leads (load unpacked); Web Store later only if needed
- [ ] Short setup doc: install, sign in to DALI OS and EMS, done

## Testing plan

Test everything against local DALI OS and a mock EMS first, so no real rooms get booked by accident.

1. **Load unpacked.** `chrome://extensions`, Developer mode on, Load unpacked. Reload the extension after each change.
2. **Local DALI OS.** Set `BASE` to localhost and log in to local DALI OS in the same browser.
3. **Mock EMS adapter.** A fake adapter that returns sample rooms and a fake reservation ID. Tests the whole DALI side with zero EMS calls.
4. **Real EMS, dry run.** Real login check and room search, stop before the submit. Log what would have been sent.
5. **One real booking.** Book a throwaway slot far in the future, confirm it shows in EMS and DALI OS, then cancel it in EMS.
6. **Edge cases.** EMS session expired mid-batch, double click on Book, room taken between search and book, event crossing midnight, pending-approval rooms. Events where there are sessions not same time within a mini-series&#32;

   Test a mini-series with mixed times: one search per time slot, and every session still ends up in one reservation.

**Debugging:** open the background worker's DevTools from the extension card ("service worker" link) to see EMS and DALI requests. Content script logs show in the normal page console.

## Risks and open questions

| Risk | Impact | Mitigation |
| --- | --- | --- |
| EMS changes its pages or requests | Search or booking breaks | Keep all EMS logic in one adapter file; show a clear error and fall back to booking by hand |
| EMS session expires mid-batch | Some sessions booked, some not | Check login on every response; pause, prompt sign-in, resume from the first unbooked session |
| Booking needs EMS approval | Room isn't actually confirmed | Store `pending` vs `confirmed`; admin rechecks in EMS |
| Room taken between search and book | Booking fails | Treat as `failed` with the EMS message; let the admin pick the next room |
| Dartmouth IT policy on automation | Could be asked to stop | Give ITC a heads-up early; it only acts as the logged-in admin, never stores credentials |
| No EMS test environment | Risk of real bookings while testing | Mock adapter + dry-run flag; one real booking you cancel |

**Open questions**

- [x] Does EMS use JSON calls or form posts? JSON (see the EMS endpoints tab)
- [ ] Does Dartmouth EMS have a sandbox or API access we can get?
- [ ] Which EMS booking template / event type should DALI bookings use?
- [ ] What criteria should rank rooms (closest to DALI, smallest that fits, AV first)?
- [ ] Should the status sync back from EMS later (pending to confirmed), or is a manual recheck fine for v1?

EMS request and payload reference: EMS endpoints
