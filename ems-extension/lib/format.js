// Loaded as a classic content script before content.js, and imported by the tests.
(() => {
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function clock(hhmm) {
    const [h, m] = hhmm.split(":").map(Number);
    const suffix = h >= 12 ? "PM" : "AM";
    return { text: `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}`, suffix };
  }

  function timeRange(start, end) {
    const a = clock(start);
    const b = clock(end);
    return a.suffix === b.suffix ? `${a.text} to ${b.text} ${b.suffix}` : `${a.text} ${a.suffix} to ${b.text} ${b.suffix}`;
  }

  function dayLabel(ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return `${DOW[date.getUTCDay()]} ${MON[m - 1]} ${d}`;
  }

  function sessionWhen(s) {
    return `${dayLabel(s.date)} · ${timeRange(s.start, s.end)}`;
  }

  function sessionStatus(s) {
    if (s.emsApprovalStatus === "confirmed") return { tone: "booked", label: `Booked · ${s.roomName}` };
    if (s.emsApprovalStatus === "pending") return { tone: "pending", label: `Needs approval · ${s.roomName}` };
    if (s.emsApprovalStatus === "denied") return { tone: "denied", label: `Denied · ${s.roomName}` };
    return { tone: "open", label: "Not booked" };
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

  globalThis.EmsFormat = { timeRange, dayLabel, sessionWhen, sessionStatus, offeringOption, isReservationPage };
})();
