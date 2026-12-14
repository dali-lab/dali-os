// Runs in the EMS page's own JS world, where RoomRequest.aspx defines
// templateRules, groups and roomRequestModel. Posts a plain copy of only the
// fields the extension uses to the content script, once on load and on request.
(() => {
  if (window.__daliEmsPageContext) return;
  window.__daliEmsPageContext = true;

  const read = (v) => {
    try {
      return typeof v === "function" ? v() : v;
    } catch {
      return undefined;
    }
  };
  const flat = (item) => {
    const out = {};
    if (!item || typeof item !== "object") return out;
    for (const [k, v] of Object.entries(item)) {
      if (v === null || ["string", "number", "boolean"].includes(typeof v)) out[k] = v;
    }
    return out;
  };
  const list = (v) => (Array.isArray(read(v)) ? read(v).map(flat) : []);

  function snapshot() {
    const rules = read(window.templateRules);
    const model = read(window.roomRequestModel);
    const groups = read(window.groups);
    const zones = rules ? read(rules.TimeZones) : null;
    const params = rules ? read(rules.Parameters) || {} : {};
    return {
      templateRules: rules
        ? {
            Id: read(rules.Id),
            TimeZoneId: read(rules.TimeZoneId),
            MinuteBias: Array.isArray(zones) && zones[0] ? read(zones[0].MinuteBias) : null,
            EventTypes: list(rules.EventTypes),
            SetupTypes: list(rules.SetupTypes),
            Facilities: list(rules.Facilities),
            MaxBookings: read(rules.MaxBookings),
            MaxDays: read(rules.MaxDays),
            FirstAllowedBookingDate: read(rules.FirstAllowedBookingDate),
            LastAllowedBookingDate: read(rules.LastAllowedBookingDate),
            ReserveStatus: read(rules.ReserveStatus),
            RequestStatus: read(rules.RequestStatus),
            ReservationsRequireContactPhone: read(params.ReservationsRequireContactPhone),
            ReservationsRequireContactEmail: read(params.ReservationsRequireContactEmail),
          }
        : null,
      groups: Array.isArray(groups)
        ? groups
            .filter((g) => g && read(g.GroupId) !== 0)
            .map((g) => ({ GroupId: read(g.GroupId), GroupName: read(g.GroupName), ContactsRequired: read(g.ContactsRequired) }))
        : [],
      modelTemplateId: model && typeof model.templateId === "function" ? read(model.templateId) : null,
    };
  }

  const post = () => {
    let context;
    try {
      context = JSON.parse(JSON.stringify(snapshot()));
    } catch {
      context = { templateRules: null, groups: [], modelTemplateId: null };
    }
    window.postMessage({ source: "dali-ems-page", context }, window.location.origin);
  };

  window.addEventListener("message", (e) => {
    if (e.source === window && e.data && e.data.source === "dali-ems-content" && e.data.type === "context-request") post();
  });
  post();
})();
