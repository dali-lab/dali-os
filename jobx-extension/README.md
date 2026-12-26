# DALI OS → JobX Timesheet (Chrome extension)

Fills the Dartmouth JobX (`Tsx_StuManageTimesheet.aspx`) timesheet from your
DALI OS **Timesheet tab** hours (`dali-api/app/calendar/routes/calendar.tsx`) —
attendance-derived entries from meeting notes plus anything you logged
manually. You pick one of your paid roles and one of its pay periods, review
the entries, and the extension saves each one into that day's row the way
JobX's **Save Entry** button would, then reloads the page once at the end. It
never submits the
timesheet — nothing reaches payroll until you submit the period in JobX.

## How it works

- The content script runs only on `Tsx_StuManageTimesheet.aspx` and adds a
  **Fill from DALI** button (bottom-right). Clicking it opens a panel:
  **Role** → **Pay period** → the entries in that period → **Fill & save**.
- Roles are named with their term (*Infrastructure Lead · 27W*). The list
  shows your current-term roles and any role with hours in the JobX page's
  pay period; older roles sit behind **Show older roles** at the bottom.
  Hours with no role attached are listed last as *No role*.
- The panel header has a **refresh** (⟳) button that re-pulls the current role
  and pay period from DALI OS, so hours logged after the panel was opened show
  up without closing and reopening it.
- The panel opens on the pay period of the JobX page you're on (marked
  *This page*), so the common case is one click. Entries whose day isn't on
  the open JobX page are shown but skipped.
- Entries JobX already has are skipped and marked *Already in JobX*. A match
  is the same day, start and end time, read from JobX's saved rows
  (`tr.QuickDisplayRow`); the note doesn't count. Restarting a fill that was
  stopped partway doesn't save anything twice.
- The server is always production DALI OS (`https://os.dali.dartmouth.edu`),
  hardcoded in `background.js`. There's no server picker — members shouldn't
  have to think about it. To test against staging or local dev, change `BASE`
  there and add the host to the manifest's `host_permissions`.
- All DALI requests go through the background service worker
  (`background.js`), not the content script. A content script's fetch counts
  as the JobX page's, so it's cross-site to DALI and Chrome drops the
  `SameSite=Lax` BetterAuth session cookie (`__Secure-dali.session_token`) — every pull came back 401. The
  worker runs on the extension's origin with `host_permissions` for DALI, so
  the cookie is sent and CORS doesn't apply.
- JobX's Save is a full-page ASP.NET postback. Rather than click it and wait
  for a reload per entry, the content script posts the same form itself with
  `fetch`: the page's form as loaded, that day's fields set, the Save button's
  name, and the hidden ASP.NET fields (`__VIEWSTATE`, `__EVENTVALIDATION`)
  from the previous response. Each save is checked by finding the entry in the
  response's saved rows; if it's missing the fill stops there. The page
  reloads once when the fill ends. **Stop** ends it after the save in flight.

## The DALI backend contract

`GET /api/timesheets/export` (`dali-api/app/routes/api.timesheets.export.ts`)

The first successful request from the extension also records a
`timesheet.extension.connected` event for the member, which unlocks the
`jobx-extension` scavenger hunt code. Opening the popup is enough.

| Param | Meaning |
|---|---|
| `hire` | `roleRefId` of a paid role, or `unassigned`. Default: a role with hours. |
| `period` | Any `YYYY-MM-DD` inside a pay period. Default: the role's latest period with hours. |

```json
{
  "timezone": "America/New_York",
  "hireKey": "cm…",
  "hireLabel": "DALI OS Developer · 26F",
  "availableHires": [{ "key": "cm…", "label": "DALI OS Developer · 26F", "recent": true }],
  "periodKey": "2026-08-30",
  "periods": [
    { "key": "2026-08-30", "start": "2026-08-30", "end": "2026-09-12",
      "label": "Aug 30 – Sep 12", "hours": 12.5, "entryCount": 6, "current": true }
  ],
  "entries": [
    { "date": "2026-09-01", "start": "14:00", "end": "16:00", "hours": 2, "description": "Sprint planning" }
  ]
}
```

Pay periods are the computed biweekly Sun–Sat fortnights from
`dali-api/app/lib/pay-period.ts` (the same ones the Timesheet tab totals by),
covering the last year. Entry times are wall-clock in your DALI timesheet
zone, which is what JobX's hour/minute/AM-PM selects take.

Entries are shaped for JobX's rules, not copied as logged
(`dali-api/app/calendar/lib/jobx-rows.ts`):

- **One day per entry.** An entry that runs past midnight comes back as one
  entry per day with the same description, the first ending at 23:59 and the
  next starting at 00:00. Each piece is filed under its own day's pay period.
- **No shared minute between roles.** JobX counts an entry's end minute as
  worked, so Role A 1–2pm and Role B 2–3pm overlap at 2:00 across the two
  timesheets and JobX refuses the second. The later entry comes back a minute
  later (2:01–3:01). If the same role picks up at its end, only its start
  moves (2:01–3:00).

## Install (developer / sideload)

1. Chrome → `chrome://extensions`
2. Toggle **Developer mode** (top-right).
3. **Load unpacked** → select this `jobx-extension/` folder.

Clicking the extension icon opens a popup that shows whether you're signed in
to DALI OS and how many paid roles it can see.

## Packaging for the Chrome Web Store

```
./package.sh
```

Bump `version` in `manifest.json` first — the Web Store rejects an upload whose
version isn't higher than the published one. The script writes
`dist/jobx-extension-<version>.zip` (gitignored) containing only the files the
extension loads; upload that zip in the Web Store Developer Dashboard under
**Package → Upload new package**.

## Use

1. Log into DALI OS in the same browser and make sure your Timesheet tab has
   the hours you want.
2. Open the JobX **Manage Time Sheet** page for the open pay period.
3. Click **Fill from DALI**, check the role and pay period, review the
   entries, and click **Fill & save**.
4. Watch the progress pill in the bottom-right. Review the saved entries in
   JobX when it's done, then submit there.

## Notes / limits

- After reloading the extension in `chrome://extensions`, refresh any open
  JobX tab — the old content script loses its connection to the extension.
- JobX takes one day per row. DALI OS splits a block that runs past midnight
  into one entry per day (see above); an entry that still ends before it
  starts is skipped.
