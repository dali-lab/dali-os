// EMS's internal JSON API (ServerApi.aspx). Loaded as a classic content script
// before content.js, and imported by the tests. Read only: nothing here books.
(() => {
  const API = "/web/ServerApi.aspx/";

  const NON_ROOM_TYPES = /corridor|walkway|hardscape|patio|lawn|plaza|terrace|outdoor|exterior|green space/i;

  class EmsSignedOutError extends Error {
    constructor() {
      super("EMS session expired, refresh the EMS page and sign in.");
      this.signedOut = true;
    }
  }

  class EmsError extends Error {}

  const ymdOf = (value) => String(value).slice(0, 10);
  const at = (ymd, hhmm) => `${ymd} ${hhmm}:00`;

  function parseD(body) {
    if (!body || typeof body !== "object" || !("d" in body)) throw new EmsError("EMS sent a response the extension can't read.");
    const d = body.d;
    if (typeof d !== "string") return d;
    try {
      return JSON.parse(d);
    } catch {
      return d;
    }
  }

  function createEmsClient({ fetchImpl = (...a) => fetch(...a), getToken }) {
    async function call(method, payload) {
      const token = getToken();
      if (!token) throw new EmsSignedOutError();
      let res;
      try {
        res = await fetchImpl(`${API}${method}`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json; charset=UTF-8",
            Accept: "application/json, text/javascript, */*; q=0.01",
            "X-Requested-With": "XMLHttpRequest",
            "dea-CSRFToken": token,
          },
          body: JSON.stringify(payload),
        });
      } catch {
        throw new EmsError("Couldn't reach EMS. Check your connection and try again.");
      }
      const type = res.headers.get("content-type") || "";
      if (res.status === 401 || res.status === 403 || (res.redirected && !res.url.includes(API)) || !type.includes("json")) {
        throw new EmsSignedOutError();
      }
      let body;
      try {
        body = await res.json();
      } catch {
        throw new EmsError("EMS sent a response the extension can't read.");
      }
      if (!res.ok) {
        throw new EmsError(body && typeof body.Message === "string" ? `EMS: ${body.Message}` : `EMS returned an error (${res.status}).`);
      }
      return parseD(body);
    }
    return { call };
  }

  function groupSlots(sessions) {
    const slots = new Map();
    for (const s of sessions) {
      const key = `${s.start}|${s.end}`;
      if (!slots.has(key)) slots.set(key, { key, start: s.start, end: s.end, dates: [], sessionIds: [] });
      const slot = slots.get(key);
      if (!slot.dates.includes(s.date)) slot.dates.push(s.date);
      slot.sessionIds.push(s.sessionId);
    }
    for (const slot of slots.values()) slot.dates.sort();
    return [...slots.values()].sort((a, b) => b.sessionIds.length - a.sessionIds.length || a.start.localeCompare(b.start));
  }

  function searchBody(ctx, slot, { headcount, buildingId = -1 }) {
    const first = slot.dates[0];
    return {
      searchData: {
        TemplateId: ctx.templateId,
        Start: at(first, slot.start),
        End: at(first, slot.end),
        Dates: slot.dates.map((d) => `${d} 00:00:00`),
        DatesGmt: null,
        TimeZoneId: ctx.timeZoneId,
        FilterType: 2,
        IsPam: false,
        BookingId: -1,
        IsVCEdit: false,
        RoomName: null,
        FavoritesOnly: false,
        PageMode: null,
        Cart: [],
      },
      filterData: {
        filters: [
          { filterName: "Locations", value: String(buildingId), displayValue: buildingId === -1 ? "(all)" : "", filterType: 8 },
          { filterName: "SetupTypes", value: "-1", displayValue: "(no preference)", filterType: 7 },
          { filterName: "Features", value: "-1", displayValue: "", filterType: 7 },
          { filterName: "Capacity", value: Math.max(1, headcount | 0), displayValue: " ", filterType: 2 },
        ],
      },
      includeFloorMaps: false,
      existingReservationId: -1,
    };
  }

  function setupTypeOf(room, fallback = null) {
    if (room.DefaultSetupTypeId > 0) return room.DefaultSetupTypeId;
    const first = Number(String(room.AvailableSetupTypes || "").split(",")[0]);
    return first > 0 ? first : fallback;
  }

  function parseAvailability(result, dates, { headcount = 0, defaultSetupTypeId = null } = {}) {
    if (!result || !Array.isArray(result.Availability)) throw new EmsError("EMS sent room results the extension can't read.");
    const busy = new Map();
    for (const c of result.Conflict || []) {
      const id = c.RoomID ?? c.RoomId;
      if (!busy.has(id)) busy.set(id, new Map());
      busy.get(id).set(ymdOf(c.Date), c.UnavailableMessage || "");
    }
    return result.Availability.filter((r) => !NON_ROOM_TYPES.test(r.RoomTypeDescription || "") && (r.Capacity ?? 0) >= headcount).map((r) => {
      const conflicts = busy.get(r.RoomId) || new Map();
      const freeDates = dates.filter((d) => !conflicts.has(d));
      return {
        roomId: r.RoomId,
        name: (r.RoomDescription || r.RoomCode || `Room ${r.RoomId}`).trim(),
        code: r.RoomCode || "",
        buildingId: r.BuildingId ?? null,
        building: (r.BuildingDescription || "").trim(),
        capacity: r.Capacity ?? 0,
        type: r.RoomTypeDescription || "",
        floor: r.Floor || "",
        recordType: r.RecordType,
        needsApproval: r.RecordType === 2,
        setupTypeId: setupTypeOf(r, defaultSetupTypeId),
        alert: r.ShowAlert && r.Alert ? r.Alert : "",
        charges: !!r.PromptForBillingReference,
        freeDates,
        busyDates: dates.filter((d) => conflicts.has(d)),
        freeForAll: freeDates.length === dates.length,
      };
    });
  }

  async function searchSlot(client, ctx, slot, opts) {
    const result = await client.call("GetAvailabilityList", searchBody(ctx, slot, opts));
    return { slot, rooms: parseAvailability(result, slot.dates, opts) };
  }

  const toInt = (v) => {
    const n = Number(v);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  };

  const ID_KEYS = ["Id", "ID", "FacilityId", "BuildingId", "EventTypeId", "SetupTypeId", "Value"];
  const LABEL_KEYS = ["Description", "Name", "DisplayName", "Text", "FacilityDescription", "BuildingDescription"];

  function option(item) {
    if (!item || typeof item !== "object") return null;
    const id = ID_KEYS.map((k) => toInt(item[k])).find(Boolean);
    const label = LABEL_KEYS.map((k) => item[k]).find((v) => typeof v === "string" && v.trim());
    return id ? { id, label: label ? label.trim() : `#${id}` } : null;
  }
  const options = (items) => (Array.isArray(items) ? items.map(option).filter(Boolean) : []);

  function ymdFromEms(value) {
    if (value == null || value === "") return null;
    const ms = /\/Date\((-?\d+)/.exec(String(value));
    if (ms) {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Number(ms[1])));
    }
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
    if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(value));
    if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
    return null;
  }

  function parseTemplateRules(context) {
    const rules = context && context.templateRules;
    if (!rules) return { ok: false, reason: "noTemplate" };
    const templateId = rules.Id === undefined || rules.Id === null ? toInt(context.modelTemplateId) : toInt(rules.Id);
    const timeZoneId = toInt(rules.TimeZoneId);
    if (!templateId) return { ok: false, reason: "noTemplate" };
    if (!timeZoneId) return { ok: false, reason: "noTimeZone" };
    const eventTypes = options(rules.EventTypes);
    const setupTypes = options(rules.SetupTypes);
    const bias = Number(rules.MinuteBias);
    return {
      ok: true,
      templateId,
      timeZoneId,
      minuteBias: Number.isFinite(bias) ? bias : null,
      eventTypes,
      conferenceEventTypeId: eventTypes.find((e) => /^conference$/i.test(e.label))?.id ?? null,
      setupTypes,
      defaultSetupTypeId: setupTypes[0]?.id ?? null,
      buildings: options(rules.Facilities),
      maxBookings: toInt(rules.MaxBookings),
      maxDays: toInt(rules.MaxDays),
      firstDate: ymdFromEms(rules.FirstAllowedBookingDate),
      lastDate: ymdFromEms(rules.LastAllowedBookingDate),
      reserveStatus: rules.ReserveStatus ?? null,
      requestStatus: rules.RequestStatus ?? null,
      requireContactPhone: !!rules.ReservationsRequireContactPhone,
      requireContactEmail: !!rules.ReservationsRequireContactEmail,
      groups: (Array.isArray(context.groups) ? context.groups : [])
        .map((g) => ({ id: toInt(g.GroupId), name: typeof g.GroupName === "string" ? g.GroupName : "", contactsRequired: !!g.ContactsRequired }))
        .filter((g) => g.id),
    };
  }

  function splitByWindow(sessions, config) {
    const inWindow = [];
    const outside = [];
    for (const s of sessions) {
      const early = config.firstDate && s.date < config.firstDate;
      const late = config.lastDate && s.date > config.lastDate;
      (early || late ? outside : inWindow).push(s);
    }
    const overLimit = config.maxBookings && inWindow.length > config.maxBookings ? config.maxBookings : null;
    return { inWindow, outside, overLimit };
  }

  function approvalStatusFor(recordType) {
    if (recordType === 1) return "confirmed";
    if (recordType === 2) return "pending";
    return null;
  }

  globalThis.EmsApi = {
    EmsSignedOutError,
    EmsError,
    parseD,
    createEmsClient,
    groupSlots,
    searchBody,
    parseAvailability,
    searchSlot,
    parseTemplateRules,
    splitByWindow,
    approvalStatusFor,
  };
})();
