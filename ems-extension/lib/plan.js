// Picks a room for each session from the EMS search results. Pure: no DOM, no
// network. Loaded as a classic content script and imported by the tests.
(() => {
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const dowOf = (ymd) => {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  };
  const timeKey = (s) => `${s.start}|${s.end}`;

  const PREFERRED_BUILDING = /\bECSC\b|Engineer and Comp/i;

  function rankScore(room, headcount) {
    const preferred = PREFERRED_BUILDING.test(`${room.building} ${room.name}`);
    return (room.needsApproval ? 1000 : 0) + (room.alert ? 100 : 0) + (preferred ? 0 : 6) + Math.abs(room.capacity - headcount);
  }

  const fits = (room, { headcount = 0, buildingId = -1, roomType = "" } = {}) =>
    room.capacity >= headcount && (buildingId === -1 || room.buildingId === buildingId) && (!roomType || room.type === roomType);

  function roomTypeOptions(results) {
    const types = new Set();
    for (const { rooms } of results) for (const r of rooms) if (r.type) types.add(r.type);
    return [...types].sort((a, b) => a.localeCompare(b));
  }

  const initials = (name) =>
    name
      .split(/\s+/)
      .filter((w) => w && !/^(and|of|the|&)$/i.test(w))
      .map((w) => w[0].toUpperCase())
      .join("");

  // Building filter choices from the rooms EMS returned, labeled by the first word of their room names.
  function buildingOptions(results) {
    const seen = new Map();
    for (const { rooms } of results) {
      for (const r of rooms) {
        if (r.buildingId == null) continue;
        if (!seen.has(r.buildingId)) seen.set(r.buildingId, { id: r.buildingId, name: r.building, words: new Map() });
        const word = r.name.split(/\s+/)[0];
        const words = seen.get(r.buildingId).words;
        words.set(word, (words.get(word) || 0) + 1);
      }
    }
    return [...seen.values()]
      .map(({ id, name, words }) => {
        const inName = (w) => name.toLowerCase().includes(w.toLowerCase());
        const [word] = [...words.entries()].sort((a, b) => b[1] - a[1] || inName(b[0]) - inName(a[0]))[0];
        const long = name.split(/\s+/).length >= 3;
        const startsWithName = word.toLowerCase() === name.split(/\s+/)[0].toLowerCase();
        const label = /[a-z]/i.test(word) && !(long && startsWithName) ? word : long ? initials(name) : name;
        return { id, name, label };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  function shortRoomName(room, label) {
    const name = room.name || "";
    if (!label || !room.building || !name.toLowerCase().startsWith(room.building.toLowerCase())) return name;
    const rest = name.slice(room.building.length).trim();
    return rest ? `${label} ${rest}` : name;
  }

  function compareRooms(a, b, headcount) {
    return rankScore(a, headcount) - rankScore(b, headcount) || a.name.localeCompare(b.name);
  }

  // Which rooms are free for which sessions, from one search result per time slot.
  function availability(sessions, results, filters) {
    const rooms = new Map();
    const free = new Map(sessions.map((s) => [s.sessionId, new Set()]));
    const bySlotDate = new Map();
    for (const s of sessions) bySlotDate.set(`${timeKey(s)}|${s.date}`, s.sessionId);
    for (const { slot, rooms: found } of results) {
      for (const r of found) {
        if (!fits(r, filters)) continue;
        if (!rooms.has(r.roomId)) rooms.set(r.roomId, r);
        for (const date of r.freeDates) {
          const id = bySlotDate.get(`${slot.start}|${slot.end}|${date}`);
          if (id && free.has(id)) free.get(id).add(r.roomId);
        }
      }
    }
    return { rooms, free };
  }

  // Rooms free for at least one session, most sessions covered first, then best ranked.
  function rankRooms(sessions, results, { headcount = 0, buildingId = -1, roomType = "" } = {}) {
    const { rooms, free } = availability(sessions, results, { headcount, buildingId, roomType });
    return [...rooms.values()]
      .map((room) => ({ room, free: sessions.filter((s) => free.get(s.sessionId).has(room.roomId)).map((s) => s.sessionId) }))
      .filter((r) => r.free.length)
      .sort((a, b) => b.free.length - a.free.length || compareRooms(a.room, b.room, headcount));
  }

  // Each session goes to the first picked room that's free for it.
  function pickPlan({ sessions, results, headcount, buildingId = -1, roomType = "", picks = null, recurrence = true }) {
    const ranked = rankRooms(sessions, results, { headcount, buildingId, roomType });
    const byId = new Map(ranked.map((r) => [r.room.roomId, r]));
    const chosen = (picks ?? [ranked.find((r) => !r.room.charges)?.room.roomId]).filter((id) => byId.has(id));
    const assign = {};
    for (const s of sessions) assign[s.sessionId] = chosen.find((id) => byId.get(id).free.includes(s.sessionId)) ?? null;
    const leftover = sessions.filter((s) => assign[s.sessionId] == null).map((s) => s.sessionId);
    return { ranked, byId, picks: chosen, assign, leftover, headcount, cartGroups: cartGroups(sessions, assign, recurrence) };
  }

  // Rooms to offer next: for the leftover sessions when there are any, otherwise every other room.
  function suggestions(plan) {
    const left = new Set(plan.leftover);
    const rest = plan.ranked.filter((r) => !plan.picks.includes(r.room.roomId));
    if (!plan.picks.length || !left.size) return rest.map((r) => ({ ...r, fills: r.free }));
    return rest
      .map((r) => ({ ...r, fills: r.free.filter((id) => left.has(id)) }))
      .filter((r) => r.fills.length)
      .sort((a, b) => b.fills.length - a.fills.length || compareRooms(a.room, b.room, plan.headcount));
  }

  // With Recurrence, same room and same time = one cart step, whatever the dates. Without it, one step per session.
  function cartGroups(sessions, assign, recurrence = true) {
    const groups = new Map();
    for (const s of sessions) {
      const roomId = assign[s.sessionId];
      if (roomId == null) continue;
      const key = recurrence ? `${roomId}|${timeKey(s)}` : s.sessionId;
      if (!groups.has(key)) groups.set(key, { roomId, start: s.start, end: s.end, sessionIds: [], dates: [] });
      const g = groups.get(key);
      g.sessionIds.push(s.sessionId);
      g.dates.push(s.date);
    }
    return [...groups.values()];
  }

  // The usual weekly pattern, and the sessions that don't fit it.
  function detectPattern(sessions) {
    if (!sessions.length) return { days: [], start: null, end: null, exceptions: [] };
    const times = new Map();
    for (const s of sessions) times.set(timeKey(s), (times.get(timeKey(s)) || 0) + 1);
    const [mainTime] = [...times.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    const atMain = sessions.filter((s) => timeKey(s) === mainTime);
    const dayCounts = new Map();
    for (const s of atMain) dayCounts.set(dowOf(s.date), (dayCounts.get(dowOf(s.date)) || 0) + 1);
    const repeated = [...dayCounts.entries()].filter(([, n]) => n >= 2).map(([d]) => d);
    const days = (repeated.length ? repeated : [...dayCounts.keys()]).sort((a, b) => a - b);
    const [start, end] = mainTime.split("|");
    const exceptions = sessions.filter((s) => timeKey(s) !== mainTime || !days.includes(dowOf(s.date))).map((s) => s.sessionId);
    return { days, dayLabels: days.map((d) => DOW[d]), start, end, exceptions };
  }

  globalThis.EmsPlan = { shortRoomName, rankScore, buildingOptions, roomTypeOptions, availability, rankRooms, pickPlan, suggestions, cartGroups, detectPattern };
})();
