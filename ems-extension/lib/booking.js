// Builds and reads the EMS calls that create a reservation (AddToCartCheck, then
// SaveReservation), and the DALI OS save that follows. Pure: no DOM, no network.
(() => {
  const at = (ymd, hhmm) => `${ymd} ${hhmm}:00`;
  const emsTime = (value) => (typeof value === "string" ? value.slice(0, 19).replace("T", " ") : null);
  const ymdOf = (value) => String(value).slice(0, 10);

  function cartCheckBody(config, step, { headcount, setupTypeId }) {
    return {
      roomId: step.roomId,
      attendance: String(headcount),
      setupTypeId,
      searchData: {
        TemplateId: config.templateId,
        Start: at(step.dates[0], step.start),
        End: at(step.dates[0], step.end),
        Dates: step.dates.map((d) => `${d} 00:00:00`),
        DatesGmt: step.dates.map((d) => `${d} 00:00:00`),
        TimeZoneId: config.timeZoneId,
        FilterType: 2,
        IsPam: false,
        BookingId: -1,
        IsVCEdit: false,
        RoomName: null,
        FavoritesOnly: false,
        PageMode: "InitialRequest",
        Cart: [],
      },
    };
  }

  const messageText = (m) => (typeof m === "string" ? m : m && (m.Message || m.Text || m.Description)) || "";

  // One cartBookings entry per date EMS says is available; every other date is unavailable.
  function parseCartCheck(result, step, { config, headcount, setupTypeId }) {
    const data = (result && result.Data) || {};
    const byDate = new Map((Array.isArray(data.AvailableDates) ? data.AvailableDates : []).map((d) => [ymdOf(d.Date), d]));
    const bookings = [];
    const unavailableDates = [];
    step.dates.forEach((date, i) => {
      const d = byDate.get(date);
      if (!d || d.Available !== 1) {
        unavailableDates.push(date);
        return;
      }
      bookings.push({
        sessionId: step.sessionIds[i],
        entry: {
          RoomId: step.roomId,
          Date: `${date} 00:00:00`,
          Start: emsTime(d.LocalStart) || at(date, step.start),
          End: emsTime(d.LocalEnd) || at(date, step.end),
          TimeZoneId: String(config.timeZoneId),
          SetupCount: String(headcount),
          SetupTypeId: d.DefaultSetupTypeId > 0 ? d.DefaultSetupTypeId : setupTypeId,
          RoomType: d.RoomType,
          RecordType: d.RecordType,
          TempRoomDescription: "",
          IsHost: false,
          GmtStart: emsTime(d.GmtStart),
          GmtEnd: emsTime(d.GmtEnd),
        },
      });
    });
    const messages = (Array.isArray(result && result.UnavailableMessages) ? result.UnavailableMessages : []).map(messageText).filter(Boolean);
    const holidays = (Array.isArray(data.Holidays) ? data.Holidays : []).map((h) => ymdOf(h.Date || h)).filter((d) => step.dates.includes(d));
    return { ok: !unavailableDates.length && !messages.length, bookings, unavailableDates, messages, holidays };
  }

  function gmtMidnight(entry) {
    if (!entry.GmtStart) return null;
    const offset = Date.parse(`${entry.GmtStart.replace(" ", "T")}Z`) - Date.parse(`${entry.Start.replace(" ", "T")}Z`);
    return new Date(Date.parse(`${entry.Date.slice(0, 10)}T00:00:00Z`) + offset).toISOString();
  }

  // EMS's form default when the last cart step had no recurrence; cartBookings carries every date.
  function noRecurrence(entries, now) {
    return {
      RecurrenceType: "daily",
      Recurrences: [],
      RandomDates: [],
      EndDate: gmtMidnight(entries[0]),
      DateType: "enddate",
      DailyCount: 1,
      DailyType: "everydays",
      DateCount: 1,
      WeeklyCount: 1,
      WeeklyDays: [],
      MonthlyType: "everymonths",
      MonthlyDay: now.getDate(),
      MonthlyCount: 1,
      MonthlyWeek: "1",
      MonthlyWeekDay: "0",
      MonthlyWeekDayCount: 1,
      IsoStartOfWeek: 7,
    };
  }

  function recurrenceFor(bookings, now = new Date()) {
    const entries = bookings.map((b) => b.entry);
    const rooms = new Set(entries.map((e) => `${e.RoomId}|${e.Start.slice(11)}|${e.End.slice(11)}`));
    if (entries.length < 2 || rooms.size !== 1) return { known: true, value: entries.length ? noRecurrence(entries, now) : null };
    const last = entries[entries.length - 1];
    return {
      known: true,
      value: {
        RecurrenceType: "random",
        Recurrences: entries.map((e) => ({ Start: e.Start, End: e.End })),
        RandomDates: entries.map((e) => e.Date.slice(0, 10)),
        EndDate: last.GmtStart ? `${last.GmtStart.replace(" ", "T")}.000Z` : null,
        DateType: "enddate",
      },
    };
  }

  function saveBody(config, bookings, details) {
    return {
      reservationId: -1,
      bookingId: -1,
      templateId: config.templateId,
      pageMode: "InitialRequest",
      cartBookings: bookings.map((b) => b.entry),
      reservationDetails: {
        EventName: details.eventName,
        EventTypeId: details.eventTypeId,
        GroupId: details.groupId,
        FirstContactId: -1,
        FirstContactName: details.contactName,
        FirstPhoneOne: details.phone,
        FirstPhoneTwo: "",
        FirstEmail: details.email,
        SecondContactId: -1,
        SecondContactName: "(none)",
        SecondContactPhoneOne: "",
        SecondContactPhoneTwo: "",
        SecondContactEmail: "",
        BillingReference: "",
        PoNumber: "",
        SendInvitation: true,
        AddConferencing: false,
        ConferencingSolution: "",
        TimezoneId: config.timeZoneId,
        PamMessage: "",
        PamPrivate: false,
        PamReminderMinutes: -1,
        PamShowTimeAs: "BUSY",
        PamSubject: details.eventName,
        Attendees: [],
      },
      files: [],
      udfs: [],
      recurrences: recurrenceFor(bookings).value,
      serviceOrders: [],
      tzMinuteBias: config.minuteBias,
    };
  }

  // Education sessions are lectures; Conference is the fallback some templates have instead.
  const EVENT_TYPE_PREFERENCE = [/^lecture$/i, /^conference$/i];

  function defaultEventTypeId(eventTypes) {
    for (const re of EVENT_TYPE_PREFERENCE) {
      const match = eventTypes.find((e) => re.test(e.label.trim()));
      if (match) return { id: match.id, preferred: true };
    }
    return { id: eventTypes[0]?.id ?? null, preferred: false };
  }

  // EMS lists contacts as "Last, First".
  function contactName(me) {
    const first = ((me && me.firstName) || "").trim();
    let last = ((me && me.lastName) || "").trim();
    let given = first;
    if (!last && first.includes(" ")) {
      const parts = first.split(/\s+/);
      last = parts.pop();
      given = parts.join(" ");
    }
    return [last, given].filter(Boolean).join(", ");
  }

  function detailsProblems(details, config) {
    const out = [];
    if (!details.eventName.trim()) out.push("Add an event name.");
    if (!details.eventTypeId) out.push("Pick an event type.");
    if (!details.groupId) out.push("Pick a group.");
    if (!details.contactName.trim()) out.push("Add a contact name.");
    if (config.requireContactPhone && !details.phone.trim()) out.push("Add a contact phone.");
    if (config.requireContactEmail && !details.email.trim()) out.push("Add a contact email.");
    return out;
  }

  function parseSaveResult(result) {
    if (!result || result.Success !== true) {
      return { ok: false, error: (result && result.ErrorMessage) || "EMS didn't create the reservation." };
    }
    let info = result.SuccessMessage;
    if (typeof info === "string") {
      try {
        info = JSON.parse(info);
      } catch {
        info = null;
      }
    }
    const id = info && Number(info.ReservationId);
    const link = info && typeof info.ReservationSummaryLink === "string" ? info.ReservationSummaryLink.replace(/^\/?(web\/)?/i, "") : null;
    const warnings = [];
    if (info && info.EmailError) warnings.push("EMS couldn't send the confirmation email.");
    if (info && info.PamError) warnings.push("EMS couldn't add the reservation to your calendar.");
    if (info && info.ConferencingError) warnings.push("EMS couldn't add conferencing.");
    return {
      ok: true,
      reservationId: Number.isSafeInteger(id) && id > 0 ? id : null,
      summaryLink: link ? `/web/${link}` : null,
      conflict: !!(info && info.HasBookingConflict),
      warnings,
    };
  }

  function daliSaveBody(saved, bookings, roomNames) {
    return {
      emsReservationId: saved.reservationId,
      emsSummaryLink: saved.summaryLink && saved.summaryLink.startsWith("/web/ReservationSummary.aspx") ? saved.summaryLink : null,
      sessions: bookings.map((b) => ({
        sessionId: b.sessionId,
        emsRoomId: b.entry.RoomId,
        roomName: roomNames.get(b.entry.RoomId) || `Room ${b.entry.RoomId}`,
        approvalStatus: b.entry.RecordType === 1 ? "confirmed" : "pending",
      })),
    };
  }

  globalThis.EmsBooking = { defaultEventTypeId, contactName, cartCheckBody, parseCartCheck, recurrenceFor, saveBody, detailsProblems, parseSaveResult, daliSaveBody };
})();
