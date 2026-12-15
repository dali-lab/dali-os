// Loaded as a classic content script before content.js, and imported by the tests.
(() => {
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function clock(hhmm) {
    const [h, m] = hhmm.split(":").map(Number);
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h >= 12 ? "pm" : "am"}`;
  }

  function timeRange(start, end) {
    return `${clock(start)} to ${clock(end)}`;
  }

  function dayLabel(ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return `${DOW[date.getUTCDay()]} ${MON[m - 1]} ${d}`;
  }

  const shortDate = (ymd) => dayLabel(ymd).slice(4);

  function listDates(dates) {
    if (dates.length <= 3) return dates.map(shortDate).join(", ");
    return `${dates.slice(0, 3).map(shortDate).join(", ")} +${dates.length - 3}`;
  }

  // "Every Mon 1pm to 2:30pm · 1 exception" when one slot covers most sessions, otherwise "Dates vary".
  function patternLabel(sessions, pattern) {
    if (!sessions.length) return "";
    const regular = sessions.length - pattern.exceptions.length;
    if (pattern.start && regular >= Math.ceil(sessions.length * 0.6) && regular >= 2) {
      const ex = pattern.exceptions.length;
      return `Every ${pattern.dayLabels.join(" and ")} ${timeRange(pattern.start, pattern.end)}${ex ? ` · ${ex} ${ex === 1 ? "exception" : "exceptions"}` : ""}`;
    }
    const times = new Set(sessions.map((s) => `${s.start}|${s.end}`)).size;
    const range = sessions.length > 1 ? `${shortDate(sessions[0].date)} to ${shortDate(sessions[sessions.length - 1].date)}` : shortDate(sessions[0].date);
    return `Dates vary · ${range}${times > 1 ? ` · ${times} different times` : ""}`;
  }

  function sessionWhen(s) {
    return `${dayLabel(s.date)}, ${timeRange(s.start, s.end)}`;
  }

  function todayYmd(now = new Date()) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  }

  // "YYYY-MM-DD HH:MM" in Eastern time, comparable with a session's date and end.
  function nowStamp(now = new Date()) {
    const time = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
    return `${todayYmd(now)} ${time}`;
  }

  function needsRoom(s, now) {
    return `${s.date} ${s.end ?? ""}` > now && (!s.emsApprovalStatus || s.emsApprovalStatus === "denied");
  }

  function offeringOption(item) {
    const n = item.sessionCount;
    const sessions = `${n} ${n === 1 ? "session" : "sessions"}`;
    const left = item.unbookedCount < n ? ` · ${item.unbookedCount} to book` : "";
    return `${item.title} · ${sessions}${left}`;
  }

  function isReservationPage(headingText) {
    return /create a reservation/i.test(headingText || "");
  }

  globalThis.EmsFormat = { timeRange, dayLabel, shortDate, listDates, patternLabel, sessionWhen, todayYmd, nowStamp, needsRoom, offeringOption, isReservationPage };
})();
