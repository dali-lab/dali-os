# EMS endpoints reference

EMS has an internal JSON API at `https://dartmouth.emscloudservice.com/web/ServerApi.aspx/<Method>`. Every call is a `POST` with `Content-Type: application/json`. The content script calls these from the EMS page, so requests are same-origin and the session cookie goes along automatically. Captured Dec 11, 2026 from the Student Requests template; payloads below are redacted.

## Shared rules

- **Template settings live in page globals** on `RoomRequest.aspx` (inline script, top-level `var`s in the page's own JS world): `templateRules` (`.Id`, `.TimeZoneId`, `.TimeZones[0].MinuteBias`, `.EventTypes`, `.SetupTypes`, `.Facilities`, `.MaxBookings`, `.MaxDays`, `.FirstAllowedBookingDate`, `.LastAllowedBookingDate`, `.ReserveStatus`, `.RequestStatus`, `.Parameters.ReservationsRequireContactPhone` / `...Email`), `groups` (`GroupId`, `GroupName`, `ContactsRequired`; skip `GroupId` 0) and `roomRequestModel.templateId()` (Knockout observable).
- EMS signs out after 20 minutes idle.

- Never store or log the `emsAuthToken` cookie. The browser sends it; the extension never touches it.
- Dates are `"YYYY-MM-DD HH:mm:ss"` in the booking's local time zone. `SaveReservation` also wants GMT times.
- IDs like `TemplateId`, `TimeZoneId`, `SetupTypeId`, `EventTypeId`, `GroupId` are read from the page or earlier calls, never hardcoded. They can differ by template and user.
- Labels in responses can be wrong (one call shows `TimeZoneId` 61 as "Mountain Time" while the GMT times confirm Eastern). Trust IDs and times, not display text.

**Required headers**

Every `ServerApi.aspx` call sends these on top of the browser's own:

```
Content-Type: application/json; charset=UTF-8
Accept: application/json, text/javascript, */*; q=0.01
X-Requested-With: XMLHttpRequest
dea-CSRFToken: <token from the page>
```

- `dea-CSRFToken` is a per-session CSRF token. It lives in a hidden input on every EMS page: \`document.getElementById("deaCSRFToken").value\`. Read it right before each request and copy it onto the header.
- Cookies (`ASP.NET_SessionId`, `__AntiXsrfToken`, `emsAuthToken`) go along automatically because the content script runs on the EMS origin. The extension never reads or stores them.
- `emsAuthToken` is reissued on each call with an expiry 8 hours out, so a session stays alive while you're active and dies after about 8 idle hours.

**Every response** is `{"d": "<JSON string>"}`. Parse `d` a second time to get the real object.

| Method | Purpose | Changes data? |
| --- | --- | --- |
| GetBrowseLocationsRooms... | Rooms and buildings allowed for a template | No |
| GetAvailabilityList | Room search for a time slot across one or more dates | No |
| AddToCartCheck | Validates one room for one slot before it goes in the cart | No |
| SaveReservation | Creates the reservation with every cart booking | **Yes** |

## GetAvailabilityList

Room search. `Dates` is a list, so one call can check the same time slot on many dates.

```json
{
  "searchData": {
    "TemplateId": 71,
    "Start": "2026-12-12 08:00:00",
    "End": "2026-12-12 09:00:00",
    "Dates": ["2026-12-12 00:00:00"],
    "DatesGmt": null,
    "TimeZoneId": 61,
    "FilterType": 2,
    "IsPam": false,
    "BookingId": -1,
    "IsVCEdit": false,
    "RoomName": null,
    "FavoritesOnly": false,
    "PageMode": null,
    "Cart": []
  },
  "filterData": {
    "filters": [
      { "filterName": "Locations", "value": "-1", "displayValue": "(all)", "filterType": 8 },
      { "filterName": "SetupTypes", "value": "-1", "displayValue": "(no preference)", "filterType": 7 },
      { "filterName": "Features", "value": "-1", "displayValue": "", "filterType": 7 },
      { "filterName": "Capacity", "value": 1, "displayValue": " ", "filterType": 2 }
    ]
  },
  "includeFloorMaps": false,
  "existingReservationId": -1
}
```

- Set `Capacity.value` to the headcount and `Locations.value` to a building ID (or `-1` for all).
- The captured call also had a `RoomId` filter (4640) from "I know what room I want". Leave it out to search every room.
- Response shape: below. A two-date search (Jan 15 and Jan 21, 2027, 8 to 9am) was captured on Dec 11.

**Response**

The body is `{"d": "<JSON string>"}`, so parse twice: `JSON.parse(res.d)`. Inside are two lists: `Availability` (one entry per room) and `Conflict` (one entry per room and date it can't be booked).

```json
{
  "Availability": [
    {
      "RoomId": 6845,
      "DaysAvailable": 2,
      "RoomCode": "B12",
      "RoomDescription": "Engineer and Comp Science Ctr B12 Conference Room",
      "BuildingId": 428,
      "BuildingCode": "TD15",
      "BuildingDescription": "Engineer and Comp Science Ctr",
      "Capacity": 12,
      "RoomTypeDescription": "Conference Room",
      "Floor": "Sub Basement Level 1",
      "RecordType": 1,
      "DefaultSetupTypeId": 9,
      "AvailableSetupTypes": "9,12",
      "Alert": "",
      "ShowAlert": false,
      "PromptForBillingReference": false,
      "UnavailableReason": 0
    },
    {
      "RoomId": 4636,
      "DaysAvailable": 1,
      "RoomDescription": "Cummings 105 ",
      "Capacity": 18,
      "...": "..."
    }
  ],
  "Conflict": [
    {
      "RoomID": 4636,
      "Date": "2027-01-15T00:00:00",
      "UnavailableReasonFlag": 0,
      "UnavailableMessage": "The location you selected is not available for all of your dates"
    }
  ],
  "FloorMaps": null
}
```

| Field | What it means for the extension |
| --- | --- |
| `DaysAvailable` | How many of the searched dates the room is free. Equal to the number of dates = free for all sessions. |
| `Conflict[]` | Exactly which dates each room is busy (`RoomID` + `Date`). Free dates = searched dates minus these. This feeds the availability map directly. |
| `Capacity` | Filter: keep rooms with capacity at least the headcount (or pass headcount in the `Capacity` filter). |
| `BuildingId` / `BuildingDescription` | Building filter and display. |
| `RoomTypeDescription` | Lets us skip non-rooms like "Public Corridor" and "Hardscape - Walkways". |
| `DefaultSetupTypeId` / `AvailableSetupTypes` | Setup type for `SaveReservation`. Some rooms have default `0`, so fall back to the first of `AvailableSetupTypes`. |
| `RecordType` | Varies by room (1 or 2) and is sent back in `cartBookings`. Copy it from here. Confirmed from EMS's own code: 1 = Reserve ("Confirmed"), 2 = Request ("Pending Request"). Drives emsApprovalStatus. |
| `Alert` / `ShowAlert` | Room notes like "reserved primarily for Thayer events". Show them, and rank these rooms lower. |
| `PromptForBillingReference` | `true` = the room charges a fee (Irving rooms). Skip by default. |

**What this means for the build**

- **One search per time slot covers every date in that slot.** Dates can be different weekdays, as long as the start and end times match. The captured search mixed a Friday and a Thursday.
- `Dates` entries worked with the time included (`"2027-01-15 08:00:00"`), while the first capture used `00:00:00`. Both seem accepted.
- The search with `Capacity: 1` returned 51 rooms, including patios and corridors. Pass the real headcount and filter by room type to keep the list short.

## AddToCartCheck

Validates one room for one slot. It does not book anything; the cart only exists in the page.

```json
{
  "roomId": 4640,
  "attendance": "8",
  "setupTypeId": 9,
  "searchData": {
    "TemplateId": 71,
    "Start": "2026-12-12 08:00:00",
    "End": "2026-12-12 09:00:00",
    "Dates": ["2026-12-12 00:00:00"],
    "DatesGmt": ["2026-12-12 00:00:00"],
    "TimeZoneId": 61,
    "FilterType": 2,
    "IsPam": false,
    "BookingId": -1,
    "IsVCEdit": false,
    "RoomName": null,
    "FavoritesOnly": false,
    "PageMode": "InitialRequest",
    "Cart": []
  }
}
```

- `attendance` is a string. `Cart` likely holds bookings already added, so conflicts inside the cart get caught.
- Response shape: below. Captured Dec 11 for room 4640 on two dates (Dec 25 and Jan 1, 8 to 9am).

**Response**

Parse `d` once more, as with every call. One check covers every date in the request and comes back with one entry per date:

```json
{
  "Data": {
    "RelatedRooms": [
      { "RoomId": 4640, "RoomDescription": "Cummings 208 ", "DefaultSetupTypeId": 9, "RecordType": 1, "RoomType": 1, "MaxCapacity": 8 }
    ],
    "AvailableDates": [
      {
        "Date": "2026-12-25T00:00:00",
        "LocalStart": "2026-12-25T08:00:00",
        "LocalEnd": "2026-12-25T09:00:00",
        "GmtStart": "2026-12-25T13:00:00",
        "GmtEnd": "2026-12-25T14:00:00",
        "RoomId": 4640,
        "Available": 1,
        "RecordType": 1,
        "RoomType": 1,
        "DefaultSetupTypeId": 9,
        "UnavailableReason": 0,
        "PromptForBillingReference": false
      },
      { "Date": "2027-01-01T00:00:00", "GmtStart": "2027-01-01T13:00:00", "...": "..." }
    ],
    "CountOfBookingsByDate": [ { "Column1": 0, "Date": "2026-12-24T00:00:00" } ],
    "Holidays": []
  },
  "UnavailableMessages": [],
  "PamAllowAllowSingleDayConflicts": false
}
```

- **`UnavailableMessages` empty = OK.** Anything in it means at least one date can't be booked; show the messages.
- **`AvailableDates` has one entry per date**, already in the shape of a `cartBookings` entry. Build each `cartBookings` entry straight from it: `RoomId`, `Date`, `LocalStart` → `Start`, `LocalEnd` → `End`, `GmtStart`, `GmtEnd`, `RecordType`, `RoomType`, plus your setup type and headcount.
- **EMS works out the GMT times for us**, daylight saving included, so the extension doesn't need its own timezone math.
- `Available: 1` per date; a taken date is probably `0` with an `UnavailableReason`. Not captured yet.
- `Holidays` lists blocked holiday dates in the range. Worth showing if not empty.

## GetBrowseLocationsRooms...

Lists the rooms the template allows for a day. Useful for building names and the room ID list.

```json
{
  "templateId": 71,
  "filterData": {
    "filters": [
      { "filterName": "Locations", "value": "-1", "displayValue": "(all)", "filterType": 8 },
      { "filterName": "SetupTypes", "value": "-1", "displayValue": "(no preference)", "filterType": 7 },
      { "filterName": "Features", "value": "-1", "displayValue": "", "filterType": 7 },
      { "filterName": "Capacity", "value": 1, "displayValue": " ", "filterType": 2 },
      { "filterName": "StartDate", "value": "2026-12-12 00:00:00", "displayValue": null, "filterType": 3 },
      { "filterName": "EndDate", "value": "2026-12-12 23:59:59", "displayValue": null, "filterType": 3 },
      { "filterName": "TimeZone", "value": 61, "displayValue": "Mountain Time", "filterType": 2 },
      { "filterName": "Rooms", "value": "6826,6825,6768,4621,...", "displayValue": null, "filterType": 7 }
    ]
  }
}
```

- Full method name and response shape: not captured yet.

## SaveReservation

The only call that creates anything. Sends the whole cart plus the details form in one request. The extension only sends it after the person clicks **Book** in the modal.

```json
{
  "reservationId": -1,
  "bookingId": -1,
  "templateId": 71,
  "pageMode": "InitialRequest",
  "cartBookings": [
    {
      "RoomId": 4640,
      "Date": "2026-12-12 00:00:00",
      "Start": "2026-12-12 08:00:00",
      "End": "2026-12-12 09:00:00",
      "TimeZoneId": "61",
      "SetupCount": "8",
      "SetupTypeId": 9,
      "RoomType": 1,
      "RecordType": 1,
      "TempRoomDescription": "",
      "IsHost": false,
      "GmtStart": "2026-12-12 13:00:00",
      "GmtEnd": "2026-12-12 14:00:00"
    }
  ],
  "reservationDetails": {
    "EventName": "DALI: <mini-series title>",
    "EventTypeId": 67,
    "GroupId": 34222,
    "FirstContactId": -1,
    "FirstContactName": "<Last, First>",
    "FirstPhoneOne": "<phone>",
    "FirstPhoneTwo": "",
    "FirstEmail": "<email>",
    "SecondContactId": -1,
    "SecondContactName": "(none)",
    "SecondContactPhoneOne": "",
    "SecondContactPhoneTwo": "",
    "SecondContactEmail": "",
    "BillingReference": "",
    "PoNumber": "",
    "SendInvitation": true,
    "AddConferencing": false,
    "ConferencingSolution": "",
    "TimezoneId": 61,
    "PamMessage": "",
    "PamPrivate": false,
    "PamReminderMinutes": -1,
    "PamShowTimeAs": "BUSY",
    "PamSubject": "DALI: <mini-series title>",
    "Attendees": []
  },
  "files": [],
  "udfs": [],
  "recurrences": {
    "RecurrenceType": "random",
    "RandomDates": ["2026-12-22", "2026-12-30"],
    "...": "other recurrence fields left at EMS defaults"
  },
  "serviceOrders": [],
  "tzMinuteBias": -300
}
```

- `cartBookings` is a list, and each entry has its own room, date and time. One reservation per mini-series with one entry per session is the simplest plan, if EMS accepts it (open item below).
- Mixed types: `TimeZoneId` and `SetupCount` are strings here, `SetupTypeId` is a number. Copy what EMS sends.
- `GmtStart`/`GmtEnd` and `tzMinuteBias` (-300 = Eastern in winter) must match the local times. Take `GmtStart`/`GmtEnd` from the `AddToCartCheck` response instead of computing them, so daylight saving switches are handled by EMS.
- `recurrences` only matters for Random bookings. Without recurrence, the expected value is unknown (open item below).
- Response shape: not captured yet. It should include the new reservation ID to save back to DALI OS.

**Response**

A failed save (details form left incomplete) returned:

```json
{
  "Success": false,
  "SuccessMessage": null,
  "ErrorMessage": "Complete all the required fields (highlighted on the Reservation Details tab).",
  "JsonData": null
}
```

- Check `Success` first and show `ErrorMessage` as is when it's `false`.

A successful save (captured Dec 11, reservation 619612) returned this. `SuccessMessage` is itself a JSON string, so it needs a third parse:

```js
const outer = await res.json();          // { d: "..." }
const result = JSON.parse(outer.d);      // { Success, SuccessMessage, ErrorMessage, JsonData }
if (!result.Success) throw new Error(result.ErrorMessage);
const info = JSON.parse(result.SuccessMessage);
```

```json
{
  "ReservationId": 619612,
  "ReservationSummaryLink": "ReservationSummary.aspx?data=...",
  "EmailSentMessage": "A confirmation email has been sent to <email>",
  "EmailError": false,
  "PamError": false,
  "ConferencingError": false,
  "UploadSuccess": true,
  "ServiceOrderViolation": false,
  "ServiceOrderViolationList": [],
  "HasBookingConflict": false
}
```

- Save `ReservationId` (and `ReservationSummaryLink`, prefixed with `/web/`) to DALI OS.
- If `HasBookingConflict` is `true`, the reservation was created but some booking clashed. Tell the person to check it in EMS.
- The other error flags (email, calendar, conferencing) mean the reservation still exists; show them as warnings, not failures.

**Multi-date save (Random recurrence, reservation 619613)**

Two dates in the same room at the same time saved as one reservation. EMS sent **both** of these:

- `cartBookings` with **one entry per date** (Dec 25 and Jan 1), each with its own `Date`, `Start`, `End`.
- `recurrences` with `RecurrenceType: "random"`, `RandomDates`, and a `Recurrences` list holding a `Start`/`End` per date.

```json
"recurrences": {
  "RecurrenceType": "random",
  "Recurrences": [
    { "Start": "2026-12-25 08:00:00", "End": "2026-12-25 09:00:00" },
    { "Start": "2027-01-1 08:00:00", "End": "2027-01-1 09:00:00" }
  ],
  "RandomDates": ["2026-12-25", "2027-01-1"],
  "EndDate": "2027-01-01T13:00:00.000Z",
  "DateType": "enddate"
}
```

Quirks in what the EMS page itself sent:

- Dates aren't zero-padded (`"2027-01-1"`), and EMS accepted them. The extension should still send padded dates.
- The second `cartBookings` entry reused the **first** date's `GmtStart`/`GmtEnd`. EMS must recompute GMT on the server, but the extension should send the correct per-date values from `AddToCartCheck` anyway.

**Mixed times in one reservation work.** Confirmed Dec 11: each time slot needs its own `GetAvailabilityList` search and its own `AddToCartCheck`, then everything goes into the cart and one `SaveReservation` creates a single reservation. So a whole mini-series becomes one reservation:

1. Group sessions by time slot (start + end), only for these calls.
2. One `GetAvailabilityList` per slot, with all that slot's dates.
3. One `AddToCartCheck` per slot and room, after the person confirms the plan.
4. One `SaveReservation` with every `cartBookings` entry from all the checks.

**`recurrences` without Recurrence.** Captured Dec 18 from a cart of two one-date groups (same room, Dec 19 and Dec 24, 8 to 9am), which EMS saved as one reservation. `cartBookings` listed both bookings, and `recurrences` was the form's default, not a description of the cart:

```json
{
  "RecurrenceType": "daily", "Recurrences": [], "RandomDates": [],
  "EndDate": "2026-12-19T05:00:00.000Z", "DateType": "enddate",
  "DailyCount": 1, "DailyType": "everydays", "DateCount": 1,
  "WeeklyCount": 1, "WeeklyDays": [],
  "MonthlyType": "everymonths", "MonthlyDay": 18, "MonthlyCount": 1,
  "MonthlyWeek": "1", "MonthlyWeekDay": "0", "MonthlyWeekDayCount": 1,
  "IsoStartOfWeek": 7
}
```

- `EndDate` is local midnight of the first date, in GMT. `MonthlyDay` was the day of the month the request was made.
- `SetupCount` was a number here (`1`), where the earlier capture sent a string. EMS takes both.
- The extension sends this default for any cart that isn't one room at one time on several dates, and the captured Random recurrence for that case.

## GetContactsForGroupTemplate

Loads the contact options for a group once Group is picked on the details form. The extension can use it to fill `FirstContactName`, phone and email instead of asking the user.

```json
{ "groupId": 16487, "templateId": 71, "contactsRequired": true }
```

- This capture used `groupId` 16487, while the earlier `SaveReservation` used 34222. Group IDs really do vary, so always read the selected group from the page.
- Response shape: not captured yet.

## SetupTypeChanged

Fires when a setup type is picked for a room (`{"roomId": 5200, "setupTypeId": "9"}`). It's a UI helper the extension doesn't need to call.

## Still to capture

- [ ] `GetAvailabilityList` response, trimmed to one or two rooms
- [ ] `AddToCartCheck` response for a taken room (free room done)
- [x] Mixed times in one reservation: works with one search and cart check per time slot, then one save
- [x] What `recurrences` looks like when Recurrence isn't used: EMS's form default, with every booking in `cartBookings` (see SaveReservation)
- [ ] Done: the CSRF token is the hidden input #deaCSRFToken
- [ ] Full name of the GetBrowseLocationsRooms method
- [ ] Where the page keeps `GroupId`, `EventTypeId` and the contact info, so the extension can read them
- [ ] Done: successful SaveReservation response (ReservationId is inside SuccessMessage)
- [ ] GetContactsForGroupTemplate response

## CancelBooking

Cancels one booking (one date) inside a reservation. Captured Dec 14 while cancelling a test reservation.

```json
{ "reservationId": 619760, "bookingId": 3269912, "cancelReason": 0, "cancelNotes": "" }
```

Response (after parsing `d`):

```json
{ "Success": true, "SuccessMessage": "The {0} booking was cancelled.", "ErrorMessage": null, "JsonData": null }
```

- Works per booking: cancelling a whole mini-series is one call per session's `bookingId`.
- `cancelReason` 0 (no reason) is accepted. The page defines `vems.cancelReasons`: 3 Weather, 4 Low Registration Interest, 5 Change of Plans, 6 Other. Reasons 5 and 6 require `cancelNotes`.
- `SuccessMessage` keeps an unfilled `{0}`; write our own message instead.
- **Gap:** `SaveReservation` returns only `ReservationId`, not booking IDs. Still to find: where the reservation summary page gets each booking's ID.
