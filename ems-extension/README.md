# DALI OS → EMS Room Booking (Chrome extension)

Books Dartmouth EMS rooms for every session of a DALI OS course, then saves the rooms back to DALI OS. Core and Admin only. The build plan is in `ems-plan.md` and the EMS request reference in `ems-endpoints.md`.

**Status: Phase 3.** The extension shows a **Book rooms from DALI OS** button on EMS's Create A Reservation page. The panel loads your courses and their sessions from DALI OS, then searches EMS for rooms for every upcoming session that still needs one. It only reads from EMS, so nothing gets booked yet.

## Install (load unpacked)

1. Go to `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick this `ems-extension/` folder.
3. Sign in to DALI OS in the same browser.
4. In EMS, open **Create A Reservation** and click **Book rooms from DALI OS** at the bottom right.

After changing a file, click the reload icon on the extension's card, then reload the EMS page.

## Pick a server

Click the extension's toolbar icon to choose **Production**, **Staging** or **Local (localhost:3001)**. The choice syncs with your Chrome profile and defaults to Production. Reopen the panel after you switch.

## How it works

- `content.js` runs on `dartmouth.emscloudservice.com/web/*`. It shows the button only when the page heading says Create A Reservation, and draws the button and panel inside a closed Shadow DOM so EMS styles can't leak in.
- Every DALI OS call goes through the background worker (`background.js` → `lib/dali.js`). A content script's fetch counts as the EMS page's, so Chrome would drop the `SameSite=Lax` DALI session cookie. The worker runs on the extension's origin with `host_permissions` for DALI, so the cookie goes along and CORS doesn't apply.
- EMS calls run in the content script (`lib/ems.js`), because it's on the EMS origin: the session cookie goes along on its own, and the CSRF token is read from `#deaCSRFToken` before every call. Responses come back as `{ d: "<JSON>" }` and are parsed twice. A missing token, a redirect, an HTML page or a 401 means you're signed out of EMS.
- Sessions are grouped by start and end time, and each group gets one `GetAvailabilityList` search covering all its dates. Past sessions and sessions that already have a room are skipped. Corridors, walkways and rooms under the headcount are dropped.
- EMS IDs are never hardcoded. On `RoomRequest.aspx`, EMS defines `templateRules`, `groups` and `roomRequestModel` as page globals. `lib/page-context.js` runs in the page's own JavaScript, copies only the fields the extension uses (template and time zone IDs, minute bias, event types, setup types, buildings, booking limits and dates, reserve and request statuses, contact requirements, and bookable groups), and posts that copy to the content script on load and whenever the panel searches. `parseTemplateRules` in `lib/ems.js` turns it into the config every EMS call uses.
- With no template picked (`templateRules` missing or `Id` 0), the panel says **Pick a template in EMS first**. Sessions outside the template's first and last allowed booking dates aren't searched, and the panel warns when there are more sessions than the template's `MaxBookings`.
- EMS signs you out after 20 minutes idle. A redirect or non-JSON response from any `ServerApi` call shows **EMS session expired, refresh the EMS page and sign in**.
- The content script and worker talk through `chrome.runtime.sendMessage({ type: "ems:dali", op, ... })`, where `op` is `list`, `get` or `save`.
- Nothing is stored except the server choice. No passwords or cookies.

## DALI OS routes

All three are Core and Admin only. They live in `dali-api/app/ems/` and are listed in CLAUDE.md's External API consumers, so they only change in additive ways.

| Call | Route |
|---|---|
| `list` | `GET /api/ems/sources/education`: `{ me, items }` |
| `get` | `GET /api/ems/sources/education/:offeringId`: `{ id, title, headcount, sessions }` |
| `save` | `PATCH /api/ems/sources/education/:offeringId/bookings` |

## Test the save call before Phase 5

The panel doesn't save yet. To check that the worker's PATCH carries your DALI cookie, open the worker's console (the **service worker** link on the extension's card) and run:

```js
const { data } = await daliDev.list();
const o = (await daliDev.get(data.items[0].id)).data;
await daliDev.save(o.id, {
  emsReservationId: 999001,
  emsSummaryLink: "/web/ReservationSummary.aspx?data=test",
  sessions: [{ sessionId: o.sessions[0].sessionId, emsRoomId: 6845, roomName: "ECSC B12 Conference Room", approvalStatus: "pending" }],
});
```

Do this only against **Local** or **Staging**. On Production it writes a real booking record and changes the session's location.

## Tests and packaging

```
npm test          # node:test, no dependencies
npm run package   # dist/ems-extension-<version>.zip
```
