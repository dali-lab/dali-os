(() => {
  if (window.__daliEmsLoaded) return;
  window.__daliEmsLoaded = true;

  const F = globalThis.EmsFormat;
  const E = globalThis.EmsApi;
  const P = globalThis.EmsPlan;

  let pageContext = null;
  const contextWaiters = [];
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== window.location.origin || e.data?.source !== "dali-ems-page") return;
    pageContext = e.data.context;
    contextWaiters.splice(0).forEach((resolve) => resolve(pageContext));
  });
  const readPageContext = () =>
    new Promise((resolve) => {
      contextWaiters.push(resolve);
      window.postMessage({ source: "dali-ems-content", type: "context-request" }, window.location.origin);
      setTimeout(() => {
        const i = contextWaiters.indexOf(resolve);
        if (i >= 0) {
          contextWaiters.splice(i, 1);
          resolve(pageContext);
        }
      }, 1000);
    });

  const ems = E.createEmsClient({ getToken: () => document.getElementById("deaCSRFToken")?.value || null });

  const TEAL = "#0F6E7D";
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .root { font: 13px/18px "Mulish", ui-sans-serif, system-ui, sans-serif; color: #13293a; }
    button { font: inherit; cursor: pointer; }
    button:disabled { cursor: default; }
    button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid ${TEAL}; outline-offset: 2px; }
    .fab {
      position: fixed; right: 24px; bottom: 24px; z-index: 2147483000;
      height: 52px; padding: 0 22px 0 18px; border: none; border-radius: 9999px;
      background: ${TEAL}; color: #fff; font-size: 17px; font-weight: 700;
      display: flex; align-items: center; gap: 10px; box-shadow: 0 10px 28px rgba(19, 41, 58, 0.25);
    }
    .fab svg { width: 20px; height: 20px; }
    .scrim { position: fixed; inset: 0; z-index: 2147483001; background: rgba(19, 41, 58, 0.4); }
    .panel {
      position: fixed; top: 40px; left: 50%; transform: translateX(-50%); z-index: 2147483002;
      width: 1000px; max-width: calc(100vw - 48px); height: 820px; max-height: calc(100vh - 80px);
      display: flex; flex-direction: column; overflow: hidden; background: #fff;
      border: 1px solid #ccd7e2; border-radius: 12px; box-shadow: 0 24px 64px rgba(19, 41, 58, 0.24);
    }
    .head { flex: 0 0 auto; display: flex; flex-direction: column; gap: 10px; padding: 14px 18px; border-bottom: 1px solid #ccd7e2; }
    .bar { display: flex; align-items: center; gap: 10px; }
    .brand { font-family: "Plus Jakarta Sans", "Mulish", sans-serif; font-weight: 700; font-size: 17px; color: #13293a; }
    .brand span { color: ${TEAL}; }
    .muted { color: #78899a; }
    .grow { flex: 1 1 auto; }
    .chip { display: flex; align-items: center; gap: 6px; padding: 1px 8px; border: 1px solid #ccd7e2; border-radius: 9999px; background: #fff; font-size: 12px; font-weight: 600; color: #13293a; }
    .chip .dot { width: 7px; height: 7px; border-radius: 9999px; background: #0f7a4d; }
    .chip.off { border-color: #c0362f; color: #c0362f; font-weight: 700; }
    .chip.off .dot { background: #c0362f; }
    .close { width: 28px; height: 28px; border: none; border-radius: 8px; background: transparent; color: #4d5c69; font-size: 18px; }
    .controls { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
    .field { display: flex; flex-direction: column; gap: 4px; }
    .field.series { flex: 0 0 300px; max-width: 100%; }
    .label { font-size: 12px; font-weight: 600; color: #4d5c69; }
    select { height: 34px; padding: 0 8px; border: 1px solid #ccd7e2; border-radius: 8px; background: #f3f6f9; font: inherit; font-weight: 600; color: #13293a; }
    select.plain { background: #fff; font-weight: 400; }
    input.hc { width: 72px; height: 34px; padding: 0 8px; border: 1px solid #ccd7e2; border-radius: 8px; font: inherit; font-weight: 700; color: #13293a; }
    .tobook { font-size: 12px; color: #4d5c69; }
    .tobook strong { color: #13293a; }
    .body { flex: 1 1 auto; overflow: auto; padding: 14px 18px; display: flex; flex-direction: column; gap: 14px; }
    .notice { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 40px 20px; border: 1px dashed #a9b9c9; border-radius: 12px; text-align: center; }
    .notice strong { font-size: 15px; }
    .notice span { color: #4d5c69; }
    .primary { height: 36px; padding: 0 18px; border: none; border-radius: 8px; background: ${TEAL}; color: #fff; font-size: 13px; font-weight: 700; }
    .primary:disabled { background: #a9b9c9; }
    .progress { display: flex; flex-direction: column; gap: 8px; padding: 14px; border-radius: 12px; background: #f3f6f9; }
    .progress .track { height: 6px; border-radius: 9999px; background: #ccd7e2; overflow: hidden; }
    .progress .fill { display: block; height: 100%; background: ${TEAL}; transition: width 0.2s; }
    .progress small { font-size: 12px; color: #4d5c69; }
    .warn { font-size: 12px; color: #8f5400; }
    .rooms { display: flex; flex-direction: column; gap: 18px; }
    .stack { display: flex; flex-direction: column; gap: 8px; }
    .shead { display: flex; align-items: center; gap: 10px; }
    .section { font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #4d5c69; }
    .ssub { font-size: 12px; color: #78899a; }
    .ssub.amber { font-weight: 700; color: #8f5400; }
    .ssub.green { font-weight: 700; color: #0f6b3f; }
    .heading { display: flex; flex-direction: column; gap: 2px; }
    .grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .card { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1.5px solid #ccd7e2; border-radius: 10px; background: #fff; }
    .card.picked { border-color: ${TEAL}; background: #e6f2f3; }
    .card-top { display: flex; align-items: center; gap: 6px; }
    .card-top strong { flex: 1 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .seats { flex: 0 0 auto; font-size: 11px; color: #78899a; }
    .card-head { display: flex; flex-direction: column; gap: 2px; }
    .meta { font-size: 11px; color: #4d5c69; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cov { display: flex; align-items: baseline; gap: 4px; }
    .cov strong { font-size: 22px; line-height: 24px; }
    .cov span { color: #4d5c69; }
    .detail { font-size: 11px; color: #78899a; margin-top: -4px; }
    .tags { display: flex; gap: 4px; flex-wrap: wrap; }
    .tag { padding: 0 6px; border-radius: 6px; background: #eaeff5; color: #4d5c69; font-size: 10px; font-weight: 700; line-height: 16px; }
    .tag.amber { background: #fdf0e0; color: #8f5400; }
    .btn { height: 28px; border: none; border-radius: 8px; background: ${TEAL}; color: #fff; font-size: 12px; font-weight: 700; margin-top: auto; }
    .btn.ghost { border: 1px solid #ccd7e2; background: #fff; color: #4d5c69; }
    .link { align-self: flex-start; padding: 0; border: none; background: transparent; color: ${TEAL}; font-size: 12px; font-weight: 700; }
    .foot { flex: 0 0 auto; display: flex; align-items: center; gap: 12px; padding: 12px 18px; border-top: 1px solid #ccd7e2; background: #f3f6f9; }
    .foot .summary { flex: 1 1 auto; font-size: 12px; color: #4d5c69; }
    .btn.wide { padding: 0 14px; height: 36px; margin-top: 0; }
    .chip.dry { border-color: #e3c58f; background: #fdf0e0; color: #8f5400; }
    .steprow { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid #ccd7e2; border-radius: 10px; background: #fff; }
    .steprow.bad { border-color: #e3c9c6; background: #fbf7f6; }
    .steprow .grow { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .steprow .detail { margin-top: 0; }
    .dot { flex: 0 0 auto; width: 8px; height: 8px; border-radius: 9999px; }
    .dot.green { background: #0f7a4d; }
    .dot.red { background: #c0362f; }
    .pill-text { flex: 0 0 auto; font-size: 12px; font-weight: 700; }
    .pill-text.green { color: #0f7a4d; }
    .pill-text.red { color: #c0362f; }
    .form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 16px; }
    .ffield { display: flex; flex-direction: column; gap: 4px; }
    .ffield .label { display: flex; align-items: center; gap: 6px; }
    .ffield input.text, .ffield select { height: 34px; padding: 0 8px; border: 1px solid #ccd7e2; border-radius: 8px; background: #fff; font: inherit; font-weight: 400; color: #13293a; }
    .ffield.auto input.text, .ffield.auto select { border-color: ${TEAL}; background: color-mix(in srgb, ${TEAL} 5%, #ffffff); }
    .src { padding: 0 6px; border-radius: 6px; background: color-mix(in srgb, ${TEAL} 12%, #ffffff); color: #0b4f59; font-size: 10px; font-weight: 700; line-height: 16px; }
    .err { font-size: 12px; font-weight: 600; color: #c0362f; }
    .ok { font-size: 12px; font-weight: 600; color: #0f7a4d; }
    .done { display: flex; flex-direction: column; gap: 6px; padding: 14px; border-radius: 10px; border: 1px solid color-mix(in srgb, ${TEAL} 35%, #ffffff); background: color-mix(in srgb, ${TEAL} 7%, #ffffff); }
    .done strong { font-size: 15px; }
    .done span { color: #4d5c69; }
    pre.payload { margin: 0; padding: 12px; max-height: 360px; overflow: auto; border-radius: 10px; background: #f3f6f9; font: 11px/16px ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; }
  `;

  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "style") node.style.cssText = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children) if (c != null && c !== false) node.append(c);
    return node;
  };
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const clockIcon = () => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>';
    return svg;
  };

  const ask = (op, extra = {}) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "ems:dali", op, ...extra }, (res) => {
          if (chrome.runtime.lastError || !res) {
            resolve({ ok: false, error: "The extension was updated. Reload this page and try again." });
          } else resolve(res);
        });
      } catch {
        resolve({ ok: false, error: "The extension was updated. Reload this page and try again." });
      }
    });

  const emptySearch = () => ({ phase: "idle", done: 0, total: 0, results: [], error: null, outside: [], overLimit: null, sessions: [] });
  const state = {
    open: false, phase: "idle", base: null, error: null, items: [], selected: null, offering: null,
    search: emptySearch(),
    config: null,
    recurrence: false,
    buildingId: -1,
    roomType: "",
    headcount: null,
    hcDraft: null,
    picks: null,
    showAll: {},
    book: null,
    me: null,
    dryRun: true,
    savedPhone: "",
    flash: null,
  };

  const host = el("div", { id: "dali-ems-root" });
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.append(el("style", {}, CSS));
  const root = el("div", { class: "root" });
  shadow.append(root);

  const openSignIn = () => state.base && window.open(`${state.base}/login`, "_blank", "noopener");

  function hasRecurrence() {
    return Array.from(document.querySelectorAll("button, a, input[type=button], [role=button]")).some((n) =>
      /^\s*recurrence\s*$/i.test(n.textContent || n.value || ""),
    );
  }

  function header() {
    const signedIn = state.phase === "ready" || state.phase === "loadingOffering";
    const bar = el(
      "div",
      { class: "bar" },
      el("span", { class: "brand" }, el("span", {}, "DALI OS"), " EMS booking"),
      el("span", { class: "grow" }),
      state.dryRun ? el("span", { class: "chip dry", title: "Turn off in the extension's toolbar popup to book for real" }, "Dry run") : null,
      signedIn ? el("span", { class: "chip" }, el("span", { class: "dot" }), "Connected to DALI OS") : null,
      state.phase === "signedOut"
        ? el("button", { type: "button", class: "chip off", onclick: openSignIn }, el("span", { class: "dot" }), "Sign in to DALI OS")
        : null,
      el("button", { type: "button", class: "close", "aria-label": "Close", onclick: close }, "×"),
    );
    const head = el("div", { class: "head" }, bar);
    if (state.items.length && signedIn) head.append(controls());
    return head;
  }

  function controls() {
    const series = el(
      "select",
      { "aria-label": "Mini-series", onchange: (e) => pick(e.target.value) },
      ...state.items.map((item) => {
        const o = el("option", { value: item.id }, F.offeringOption(item));
        if (item.id === state.selected) o.selected = true;
        return o;
      }),
    );
    const row = el("div", { class: "controls" }, el("label", { class: "field series" }, el("span", { class: "label" }, "Mini-series"), series));
    if (state.offering) {
      const commit = () => {
        const n = parseInt(state.hcDraft ?? "", 10);
        state.hcDraft = null;
        if (Number.isFinite(n) && n > 0) state.headcount = n;
        render();
      };
      row.append(
        el(
          "label",
          { class: "field" },
          el("span", { class: "label" }, "Headcount"),
          el("input", {
            type: "number",
            min: "1",
            class: "hc",
            value: state.hcDraft ?? String(headcount()),
            oninput: (e) => (state.hcDraft = e.target.value),
            onblur: () => state.hcDraft != null && commit(),
            onkeydown: (e) => e.key === "Enter" && commit(),
          }),
        ),
      );
      const buildings = P.buildingOptions(state.search.results);
      if (buildings.length > 1) {
        const select = el(
          "select",
          {
            class: "plain",
            onchange: (e) => {
              state.buildingId = Number(e.target.value);
              state.showAll = {};
              render();
            },
          },
          el("option", { value: "-1" }, "Any building"),
          ...buildings.map((b) => el("option", { value: String(b.id) }, b.name)),
        );
        select.value = String(state.buildingId);
        row.append(el("label", { class: "field" }, el("span", { class: "label" }, "Building"), select));
      }
      const types = P.roomTypeOptions(state.search.results);
      if (types.length > 1) {
        const select = el(
          "select",
          {
            class: "plain",
            onchange: (e) => {
              state.roomType = e.target.value;
              state.showAll = {};
              render();
            },
          },
          el("option", { value: "" }, "Any room type"),
          ...types.map((t) => el("option", { value: t }, t)),
        );
        select.value = state.roomType;
        row.append(el("label", { class: "field" }, el("span", { class: "label" }, "Room type"), select));
      }
    }
    return row;
  }

  const notice = (title, text, ...actions) => el("div", { class: "notice" }, el("strong", {}, title), text ? el("span", {}, text) : null, ...actions);

  function body() {
    const b = el("div", { class: "body" });
    if (state.phase === "loading") b.append(progress("Loading your mini-series from DALI OS...", null, null));
    else if (state.phase === "signedOut") {
      b.append(
        notice(
          "Sign in to DALI OS to load your mini-series",
          "The extension needs your DALI OS session to read sessions and save booked rooms back.",
          el("button", { type: "button", class: "primary", onclick: openSignIn }, "Sign in to DALI OS"),
          el("button", { type: "button", class: "primary", onclick: load }, "Try again"),
        ),
      );
    } else if (state.phase === "error") {
      b.append(notice("Couldn't load from DALI OS", state.error, el("button", { type: "button", class: "primary", onclick: load }, "Try again")));
    } else if (state.phase === "ready" && !state.items.length) {
      b.append(notice("No mini-series to book", "Courses with upcoming sessions show up here."));
    } else if (state.phase === "loadingOffering") {
      b.append(progress("Loading sessions from DALI OS...", null, null));
    } else if (state.phase === "ready" && state.offering && state.book) {
      b.append(...bookingView());
    } else if (state.phase === "ready" && state.offering) {
      b.append(...offeringView());
    }
    if (state.flash) b.prepend(el("span", { class: "ok" }, state.flash));
    return b;
  }

  function progress(title, pct, step) {
    return el(
      "div",
      { class: "progress", role: "status" },
      el("strong", {}, title),
      pct == null ? null : el("span", { class: "track" }, el("span", { class: "fill", style: `width: ${pct}%` })),
      step ? el("small", {}, step) : null,
    );
  }

  const headcount = () => state.headcount ?? state.offering?.headcount ?? 1;

  function currentPlan() {
    const sr = state.search;
    if (sr.phase !== "done") return null;
    return P.pickPlan({
      sessions: sr.sessions,
      results: sr.results,
      headcount: headcount(),
      buildingId: state.buildingId,
      roomType: state.roomType,
      picks: state.picks,
      recurrence: state.recurrence,
    });
  }

  function setPicks(picks) {
    state.picks = picks;
    render();
  }

  function searchState() {
    const sr = state.search;
    if (sr.phase === "searching") {
      const pct = sr.total ? Math.max(8, Math.round((sr.done / sr.total) * 100)) : 8;
      return progress(`Searching EMS for ${plural(sr.sessions.length, "session")}...`, pct, `${plural(sr.total, "search", "searches")}, one per time slot`);
    }
    if (sr.phase === "signedOut")
      return notice("EMS session expired", sr.error, el("button", { type: "button", class: "primary", onclick: () => window.location.reload() }, "Refresh EMS"));
    if (sr.phase === "noTemplate")
      return notice("Pick a template in EMS first", "Choose a template on this EMS page, then search again.", el("button", { type: "button", class: "primary", onclick: runSearch }, "Search again"));
    if (sr.phase === "error") return notice("Couldn't search EMS", sr.error, el("button", { type: "button", class: "primary", onclick: runSearch }, "Search again"));
    if (sr.phase === "nothing") return notice("Everything is booked", "Every upcoming session in this mini-series already has a room.");
    return null;
  }

  function limitWarnings() {
    const sr = state.search;
    const c = state.config;
    const out = [];
    if (sr.outside.length) {
      const range = [c?.firstDate, c?.lastDate].filter(Boolean).join(" to ");
      const n = sr.outside.length;
      out.push(
        el(
          "span",
          { class: "warn" },
          `${n === 1 ? "1 session is" : `${n} sessions are`} outside this template's booking dates${range ? ` (${range})` : ""}, so ${n === 1 ? "it isn't" : "they aren't"} searched: ${F.listDates(sr.outside.map((s) => s.date))}.`,
        ),
      );
    }
    if (sr.overLimit) out.push(el("span", { class: "warn" }, `This EMS template allows ${sr.overLimit} ${sr.overLimit === 1 ? "booking" : "bookings"} per reservation, and this course has more sessions than that to book.`));
    return out;
  }

  const datesOf = (ids) => {
    const byId = new Map(state.search.sessions.map((s) => [s.sessionId, s.date]));
    return ids.map((id) => byId.get(id));
  };

  let buildingLabels = new Map();

  function roomMeta(room) {
    const building = buildingLabels.get(room.buildingId) || room.building;
    return [building, room.code ? `Room ${room.code}` : null, room.type || null].filter(Boolean).join(" · ");
  }

  function roomCard({ room, count, of, detail, picked, button }) {
    const tags = [];
    if (room.needsApproval) tags.push(el("span", { class: "tag amber", title: "EMS staff approve this room before it's booked" }, "Request only"));
    if (room.charges) tags.push(el("span", { class: "tag amber" }, "Fee"));
    if (room.alert) tags.push(el("span", { class: "tag", title: room.alert }, "Note"));
    return el(
      "div",
      { class: `card${picked ? " picked" : ""}` },
      el(
        "div",
        { class: "card-head" },
        el("div", { class: "card-top" }, el("strong", { title: room.name }, P.shortRoomName(room, buildingLabels.get(room.buildingId))), el("span", { class: "seats" }, `${room.capacity} seats`)),
        el("span", { class: "meta", title: room.building }, roomMeta(room)),
      ),
      el("div", { class: "cov" }, el("strong", {}, String(count)), el("span", {}, of)),
      detail ? el("span", { class: "detail" }, detail) : null,
      tags.length ? el("div", { class: "tags" }, ...tags) : null,
      button,
    );
  }

  function sectionHead(title, sub, subClass = "") {
    return el("div", { class: "shead" }, el("span", { class: "section" }, title), sub ? el("span", { class: `ssub ${subClass}` }, sub) : null);
  }

  function toBookInfo() {
    const open = state.search.sessions;
    const pattern = F.patternLabel(open, P.detectPattern(open));
    return el("span", { class: "tobook" }, el("strong", {}, `${open.length} to book`), pattern ? ` · ${pattern}` : "");
  }

  function roomsView(plan) {
    buildingLabels = new Map(P.buildingOptions(state.search.results).map((b) => [b.id, b.label]));
    const open = state.search.sessions;
    const total = open.length;
    const out = el("div", { class: "rooms" });
    if (!plan.ranked.length) {
      out.append(notice("No rooms match these filters", "Try another building or a smaller headcount."));
      return out;
    }
    const allIds = open.map((s) => s.sessionId);
    if (plan.picks.length) {
      const covered = total - plan.leftover.length;
      out.append(
        el(
          "div",
          { class: "stack" },
          el(
            "div",
            { class: "heading" },
            sectionHead("Your rooms", plan.leftover.length ? `${covered} of ${total} sessions covered` : `All ${total} sessions covered`, plan.leftover.length ? "amber" : "green"),
            toBookInfo(),
          ),
          el(
            "div",
            { class: "grid3" },
            ...plan.picks.map((id) => {
              const r = plan.byId.get(id);
              const mine = allIds.filter((sid) => plan.assign[sid] === id);
              const taken = allIds.filter((sid) => !r.free.includes(sid));
              return roomCard({
                room: r.room,
                count: mine.length,
                of: `/ ${total} sessions`,
                detail: id === plan.picks[0] ? (taken.length ? `Taken ${F.listDates(datesOf(taken))}` : null) : `Covers ${F.listDates(datesOf(mine))}`,
                picked: true,
                button: el("button", { type: "button", class: "btn ghost", onclick: () => setPicks(plan.picks.filter((p) => p !== id)) }, "Remove"),
              });
            }),
          ),
        ),
      );
    }

    const pool = P.suggestions(plan);
    const fillMode = plan.picks.length && plan.leftover.length;
    const swapMode = plan.picks.length && !plan.leftover.length;
    const title = !plan.picks.length
      ? "Pick a room"
      : fillMode
        ? plan.leftover.length === 1
          ? "Rooms for the other session"
          : `Rooms for the other ${plan.leftover.length} sessions`
        : "Other rooms";
    const sub = !plan.picks.length ? "sorted by how many sessions each covers" : fillMode ? F.listDates(datesOf(plan.leftover)) : "to swap in, sorted by sessions covered";
    if (!pool.length && fillMode) {
      out.append(el("div", { class: "stack" }, sectionHead(title, sub), el("span", { class: "warn" }, "No other room is free for these sessions. Try another building or a smaller headcount.")));
      return out;
    }
    if (!pool.length) return out;
    const section = el("div", { class: "stack" }, el("div", { class: "heading" }, sectionHead(title, sub), plan.picks.length ? null : toBookInfo()));
    const shown = state.showAll.rooms ? pool : pool.slice(0, 6);
    section.append(
      el(
        "div",
        { class: "grid3" },
        ...shown.map((r) => {
          const taken = allIds.filter((sid) => !r.free.includes(sid));
          return roomCard({
            room: r.room,
            count: fillMode ? r.fills.length : r.free.length,
            of: fillMode ? `/ ${plan.leftover.length}` : `/ ${total} sessions`,
            detail: fillMode ? `Fills ${F.listDates(datesOf(r.fills))}` : taken.length ? `Taken ${F.listDates(datesOf(taken))}` : null,
            button: el(
              "button",
              {
                type: "button",
                class: "btn",
                onclick: () => setPicks(swapMode ? [r.room.roomId] : [...plan.picks, r.room.roomId]),
              },
              swapMode ? "Use this room instead" : "Add room",
            ),
          });
        }),
      ),
    );
    if (pool.length > shown.length)
      section.append(
        el(
          "button",
          {
            type: "button",
            class: "link",
            onclick: () => {
              state.showAll = { rooms: true };
              render();
            },
          },
          `Show all ${pool.length} rooms`,
        ),
      );
    out.append(section);
    return out;
  }

  function offeringView() {
    const plan = currentPlan();
    const out = [...limitWarnings()];
    const s = searchState();
    if (s) out.push(s);
    if (plan) out.push(roomsView(plan));
    return out;
  }

  function footer() {
    if (state.phase !== "ready" || !state.offering) return null;
    if (state.book) return bookFooter();
    const plan = currentPlan();
    const toBook = plan ? state.search.sessions.length - plan.leftover.length : 0;
    const steps = plan ? plan.cartGroups.length : 0;
    return el(
      "div",
      { class: "foot" },
      el("span", { class: "summary" }, plan && toBook ? `${plural(steps, "cart step")}${plan.leftover.length ? ` · ${plan.leftover.length} without a room` : ""}` : ""),
      el("button", { type: "button", class: "primary", disabled: !toBook, onclick: () => startCheck(plan) }, `Add ${plural(toBook, "session")} to cart`),
    );
  }

  const BK = globalThis.EmsBooking;

  function defaultDetails(config) {
    const me = state.me || {};
    const name = BK.contactName(me);
    const eventType = BK.defaultEventTypeId(config.eventTypes);
    const group = config.groups.find((g) => name && g.name.toLowerCase() === name.toLowerCase()) || config.groups[0];
    const phone = me.phone || state.savedPhone || "";
    return {
      values: {
        eventName: `DALI: ${state.offering.title}`,
        eventTypeId: eventType.id,
        groupId: group?.id ?? null,
        contactName: name,
        phone,
        email: me.email || "",
      },
      sources: {
        eventName: "Mini-series",
        eventTypeId: eventType.preferred ? "Default" : null,
        groupId: group && name && group.name.toLowerCase() === name.toLowerCase() ? "You" : null,
        contactName: name ? "DALI OS" : null,
        phone: me.phone ? "DALI OS" : state.savedPhone ? "Saved" : null,
        email: me.email ? "DALI OS" : null,
      },
    };
  }

  async function startCheck(plan) {
    const config = state.config;
    const roomNames = new Map(plan.ranked.map((r) => [r.room.roomId, r.room.name]));
    const steps = plan.cartGroups.map((g) => ({ step: g, roomName: roomNames.get(g.roomId), check: null, error: null }));
    const offeringId = state.offering.id;
    const { values, sources } = defaultDetails(config);
    state.book = { phase: "checking", steps, current: 0, roomNames, details: values, sources, problems: [], error: null };
    render();
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      state.book.current = i;
      render();
      const setupTypeId = plan.byId.get(s.step.roomId)?.room.setupTypeId ?? config.defaultSetupTypeId;
      try {
        const result = await ems.call("AddToCartCheck", BK.cartCheckBody(config, s.step, { headcount: headcount(), setupTypeId }));
        if (state.offering?.id !== offeringId || !state.book) return;
        s.check = BK.parseCartCheck(result, s.step, { config, headcount: headcount(), setupTypeId });
      } catch (err) {
        if (state.offering?.id !== offeringId || !state.book) return;
        if (err && err.signedOut) {
          state.book.phase = "review";
          state.book.error = err.message;
          state.book.signedOut = true;
          return render();
        }
        s.error = err && err.message ? err.message : "Couldn't check this room in EMS.";
      }
    }
    state.book.phase = "review";
    render();
  }

  const bookedEntries = () => (state.book ? state.book.steps.flatMap((s) => (s.check ? s.check.bookings : [])) : []);

  async function createReservation() {
    const book = state.book;
    const config = state.config;
    const d = book.details;
    book.problems = BK.detailsProblems(d, config);
    book.error = null;
    if (book.problems.length) return render();
    const bookings = bookedEntries();
    if (d.phone && !state.me?.phone) {
      state.savedPhone = d.phone;
      chrome.storage.local.set({ emsPhone: d.phone });
    }
    const body = BK.saveBody(config, bookings, d);
    if (state.dryRun) {
      console.info("[DALI OS] Dry run: SaveReservation request", body);
      book.phase = "dryRun";
      book.payload = body;
      return render();
    }
    book.phase = "saving";
    render();
    let saved;
    try {
      saved = BK.parseSaveResult(await ems.call("SaveReservation", body));
    } catch (err) {
      book.phase = "review";
      book.error = err && err.message ? err.message : "Couldn't reach EMS.";
      book.signedOut = !!(err && err.signedOut);
      return render();
    }
    if (!saved.ok) {
      book.phase = "review";
      book.error = saved.error;
      return render();
    }
    book.phase = "done";
    book.saved = saved;
    render();
    if (saved.reservationId) await saveToDali(BK.daliSaveBody(saved, bookings, book.roomNames));
  }

  async function saveToDali(daliBody) {
    const book = state.book;
    const offeringId = state.offering.id;
    book.daliBody = daliBody;
    book.dali = "saving";
    render();
    const res = await ask("save", { id: offeringId, body: daliBody });
    if (res.ok) {
      book.dali = "saved";
      chrome.storage.local.remove("pendingDaliSave");
    } else {
      book.dali = "failed";
      book.daliError = res.error;
      chrome.storage.local.set({ pendingDaliSave: { base: state.base, offeringId, body: daliBody } });
    }
    render();
  }

  async function retryPendingSave() {
    const { pendingDaliSave: p } = await chrome.storage.local.get("pendingDaliSave");
    if (!p || p.base !== state.base) return;
    const res = await ask("save", { id: p.offeringId, body: p.body });
    if (res.ok) {
      chrome.storage.local.remove("pendingDaliSave");
      state.flash = `Saved reservation ${p.body.emsReservationId} to DALI OS.`;
      render();
    }
  }

  function field(label, key, control) {
    const src = state.book.sources[key];
    return el(
      "label",
      { class: `ffield${src ? " auto" : ""}` },
      el("span", { class: "label" }, label, src ? el("span", { class: "src" }, src) : null),
      control,
    );
  }

  function textInput(key, type = "text") {
    return el("input", {
      type,
      class: "text",
      value: state.book.details[key] ?? "",
      oninput: (e) => {
        state.book.details[key] = e.target.value;
        state.book.sources[key] = null;
        e.target.closest(".ffield")?.classList.remove("auto");
        e.target.closest(".ffield")?.querySelector(".src")?.remove();
      },
    });
  }

  function selectInput(key, options) {
    const select = el(
      "select",
      {
        class: "plain",
        onchange: (e) => {
          state.book.details[key] = Number(e.target.value) || null;
          state.book.sources[key] = null;
          render();
        },
      },
      el("option", { value: "" }, "Pick one"),
      ...options.map((o) => el("option", { value: String(o.id) }, o.label)),
    );
    select.value = state.book.details[key] == null ? "" : String(state.book.details[key]);
    return select;
  }

  function stepLabel(s) {
    return `${s.roomName} · ${F.timeRange(s.step.start, s.step.end)} · ${plural(s.step.dates.length, "date")}`;
  }

  function bookingView() {
    const book = state.book;
    const out = [];
    if (book.phase === "checking") {
      const s = book.steps[book.current];
      out.push(progress(`Checking cart step ${book.current + 1} of ${book.steps.length}...`, Math.round((book.current / book.steps.length) * 100) || 8, s ? stepLabel(s) : null));
      return out;
    }
    if (book.phase === "done") return doneView();
    if (book.phase === "dryRun") return dryRunView();

    const entries = bookedEntries();
    const total = book.steps.reduce((n, s) => n + s.step.dates.length, 0);
    out.push(
      el(
        "div",
        { class: "stack" },
        el(
          "div",
          { class: "heading" },
          sectionHead("Cart", entries.length === total ? `All ${plural(total, "session")} ready` : `${entries.length} of ${total} sessions ready`, entries.length === total ? "green" : "amber"),
        ),
        ...book.steps.map((s) => {
          const ok = s.check && s.check.ok;
          const lines = [];
          if (s.error) lines.push(s.error);
          if (s.check) {
            if (s.check.unavailableDates.length) lines.push(`Not available ${F.listDates(s.check.unavailableDates)}`);
            lines.push(...s.check.messages);
            if (s.check.holidays.length) lines.push(`Holiday ${F.listDates(s.check.holidays)}`);
          }
          const approval = s.check && s.check.bookings.some((b) => b.entry.RecordType === 2);
          return el(
            "div",
            { class: `steprow${ok ? "" : " bad"}` },
            el("span", { class: `dot ${ok ? "green" : "red"}` }),
            el("span", { class: "grow" }, el("strong", {}, stepLabel(s)), el("span", { class: "detail" }, F.listDates(s.step.dates)), ...lines.map((l) => el("span", { class: "warn" }, l))),
            approval ? el("span", { class: "tag amber" }, "Request only") : null,
            el("span", { class: `pill-text ${ok ? "green" : "red"}` }, ok ? "Ready" : s.check && s.check.bookings.length ? `${s.check.bookings.length} of ${s.step.dates.length} ready` : "Not available"),
          );
        }),
      ),
    );
    if (book.signedOut) {
      out.push(notice("EMS session expired", book.error, el("button", { type: "button", class: "primary", onclick: () => window.location.reload() }, "Refresh EMS")));
      return out;
    }
    if (!entries.length) {
      out.push(el("span", { class: "warn" }, "Nothing in the cart can be booked. Go back and pick other rooms."));
      return out;
    }

    const config = state.config;
    out.push(
      el(
        "div",
        { class: "stack" },
        sectionHead("Reservation details", "Check these, then create the reservation"),
        el(
          "div",
          { class: "form" },
          field("Event name", "eventName", textInput("eventName")),
          field("Event type", "eventTypeId", selectInput("eventTypeId", config.eventTypes)),
          field("Group", "groupId", selectInput("groupId", config.groups.map((g) => ({ id: g.id, label: g.name })))),
          field("1st contact", "contactName", textInput("contactName")),
          field(`1st contact phone${config.requireContactPhone ? "" : " (optional)"}`, "phone", textInput("phone", "tel")),
          field(`1st contact email${config.requireContactEmail ? "" : " (optional)"}`, "email", textInput("email", "email")),
        ),
        ...book.problems.map((p) => el("span", { class: "warn" }, p)),
        book.error ? el("span", { class: "err" }, book.error) : null,
        !BK.recurrenceFor(entries).known
          ? el(
              "span",
              { class: "warn" },
              "EMS hasn't been captured booking one date, or more than one room or time, in a single reservation yet, so only a dry run is available for this cart.",
            )
          : null,
      ),
    );
    return out;
  }

  function doneView() {
    const book = state.book;
    const s = book.saved;
    const out = [];
    const link = s.summaryLink ? el("a", { href: s.summaryLink, target: "_blank", rel: "noopener", class: "link" }, "Open in EMS") : null;
    out.push(
      el(
        "div",
        { class: "done" },
        el("strong", {}, s.reservationId ? `Reservation ${s.reservationId} created in EMS` : "Reservation created in EMS"),
        s.reservationId ? null : el("span", { class: "warn" }, "EMS didn't send back a reservation ID, so it wasn't saved to DALI OS. Find it in EMS under My Reservations."),
        link,
      ),
    );
    if (s.conflict) out.push(el("span", { class: "warn" }, "EMS says some bookings clash. Check the reservation in EMS."));
    out.push(...s.warnings.map((w) => el("span", { class: "warn" }, w)));
    if (book.dali === "saving") out.push(progress("Saving to DALI OS...", null, null));
    if (book.dali === "saved") out.push(el("span", { class: "ok" }, `Saved to DALI OS: the room for ${plural(book.daliBody.sessions.length, "session")}. They now show as booked on the mini-series page.`));
    if (book.dali === "failed")
      out.push(
        el(
          "div",
          { class: "stack" },
          el("span", { class: "err" }, `Couldn't save to DALI OS: ${book.daliError} The extension will try again the next time you open it.`),
          el("button", { type: "button", class: "btn ghost", style: "align-self: flex-start; padding: 0 12px", onclick: () => saveToDali(book.daliBody) }, "Try again now"),
        ),
      );
    return out;
  }

  function dryRunView() {
    const book = state.book;
    return [
      el(
        "div",
        { class: "done" },
        el("strong", {}, "Dry run: nothing was sent to EMS"),
        el("span", {}, `This is the SaveReservation request the extension would send, with ${plural(book.payload.cartBookings.length, "booking")}. It's also in this page's console. Turn off dry run in the extension's toolbar popup to book for real.`),
      ),
      el("pre", { class: "payload" }, JSON.stringify(book.payload, null, 2)),
    ];
  }

  function bookFooter() {
    const book = state.book;
    const back = el(
      "button",
      {
        type: "button",
        class: "btn ghost wide",
        disabled: book.phase === "checking" || book.phase === "saving",
        onclick: () => {
          state.book = null;
          render();
        },
      },
      "Back to rooms",
    );
    if (book.phase === "done") {
      return el(
        "div",
        { class: "foot" },
        el("span", { class: "summary" }),
        el(
          "button",
          {
            type: "button",
            class: "primary",
            disabled: book.dali === "saving",
            onclick: () => {
              state.book = null;
              pick(state.selected);
            },
          },
          "Done",
        ),
      );
    }
    if (book.phase === "dryRun") {
      return el(
        "div",
        { class: "foot" },
        back,
        el("span", { class: "summary" }),
        el(
          "button",
          {
            type: "button",
            class: "primary",
            onclick: () => {
              book.phase = "review";
              render();
            },
          },
          "Back to details",
        ),
      );
    }
    const entries = bookedEntries();
    const ready = book.phase === "review" && entries.length && !book.signedOut;
    const realAllowed = ready && BK.recurrenceFor(entries).known;
    return el(
      "div",
      { class: "foot" },
      back,
      el("span", { class: "summary" }, state.dryRun ? "Dry run is on" : ""),
      el(
        "button",
        { type: "button", class: "primary", disabled: !(state.dryRun ? ready : realAllowed), onclick: createReservation },
        book.phase === "saving" ? "Creating..." : state.dryRun ? `Dry run: build the request` : `Create reservation · ${plural(entries.length, "session")}`,
      ),
    );
  }

  async function runSearch() {
    const o = state.offering;
    if (!o) return;
    state.recurrence = hasRecurrence();
    const open = o.sessions.filter((s) => F.needsRoom(s, F.nowStamp()));
    if (!open.length) {
      state.search = { ...emptySearch(), phase: "nothing" };
      return render();
    }
    const config = E.parseTemplateRules(await readPageContext());
    if (state.offering?.id !== o.id) return;
    if (!config.ok) {
      state.config = null;
      state.search = { ...emptySearch(), phase: "noTemplate" };
      return render();
    }
    state.config = config;
    const { inWindow, outside, overLimit } = E.splitByWindow(open, config);
    const slots = E.groupSlots(inWindow);
    const id = o.id;
    state.search = { ...emptySearch(), phase: slots.length ? "searching" : "outsideOnly", total: slots.length, outside, overLimit, sessions: inWindow };
    render();
    if (!slots.length) return;
    try {
      for (const slot of slots) {
        const result = await E.searchSlot(ems, config, slot, { headcount: 1, buildingId: -1, defaultSetupTypeId: config.defaultSetupTypeId });
        if (state.offering?.id !== id) return;
        state.search.results.push(result);
        state.search.done += 1;
        render();
      }
      state.search.phase = "done";
    } catch (err) {
      if (state.offering?.id !== id) return;
      state.search.phase = err && err.signedOut ? "signedOut" : "error";
      state.search.error = err && err.message ? err.message : "Couldn't search EMS.";
    }
    render();
  }

  function render() {
    const scrollTop = root.querySelector(".body")?.scrollTop ?? 0;
    root.replaceChildren();
    if (!state.open) {
      shown = shouldShowButton();
      if (shown) {
        root.append(
          el(
            "button",
            { type: "button", class: "fab", onclick: openPanel },
            clockIcon(),
            el("span", {}, "Book rooms from DALI OS"),
          ),
        );
      }
      return;
    }
    root.append(
      el("div", { class: "scrim", onclick: close }),
      el("aside", { class: "panel", role: "dialog", "aria-modal": "true", "aria-label": "Book rooms from DALI OS" }, header(), body(), footer()),
    );
    const scroller = root.querySelector(".body");
    if (scroller) scroller.scrollTop = scrollTop;
  }

  function fail(res) {
    state.base = res.base ?? state.base;
    state.phase = res.signedOut ? "signedOut" : "error";
    state.error = res.error;
    render();
  }

  async function load() {
    state.phase = "loading";
    render();
    const res = await ask("list");
    if (!res.ok) return fail(res);
    state.base = res.base;
    state.items = res.data.items;
    state.me = res.data.me || null;
    retryPendingSave();
    state.phase = "ready";
    if (!state.items.some((i) => i.id === state.selected)) state.selected = state.items[0]?.id ?? null;
    if (state.selected) return pick(state.selected);
    render();
  }

  async function pick(id) {
    state.selected = id;
    state.offering = null;
    state.search = emptySearch();
    state.headcount = null;
    state.hcDraft = null;
    state.picks = null;
    state.book = null;
    state.showAll = {};
    state.buildingId = -1;
    state.roomType = "";
    state.phase = "loadingOffering";
    render();
    const res = await ask("get", { id });
    if (state.selected !== id) return;
    if (!res.ok) return fail(res);
    state.offering = res.data;
    state.phase = "ready";
    render();
    runSearch();
  }

  function openPanel() {
    state.open = true;
    state.flash = null;
    chrome.storage.sync.get("dryRun").then(({ dryRun }) => {
      state.dryRun = dryRun !== false;
      render();
    });
    chrome.storage.local.get("emsPhone").then(({ emsPhone }) => (state.savedPhone = emsPhone || ""));
    state.recurrence = hasRecurrence();
    load();
  }

  function close() {
    state.open = false;
    render();
  }

  function shouldShowButton() {
    const heading = [document.title, ...Array.from(document.querySelectorAll("h1, h2, header, nav"), (n) => n.textContent)].join(" ");
    return F.isReservationPage(heading);
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.open) close();
  });

  let pending = 0;
  let shown = null;
  new MutationObserver(() => {
    if (state.open) return;
    clearTimeout(pending);
    pending = setTimeout(() => {
      const next = shouldShowButton();
      if (next !== shown) render();
    }, 300);
  }).observe(document.body, { childList: true, subtree: true });

  document.documentElement.append(host);
  render();
})();
