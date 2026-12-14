(() => {
  if (window.__daliEmsLoaded) return;
  window.__daliEmsLoaded = true;

  const F = globalThis.EmsFormat;
  const E = globalThis.EmsApi;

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

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .root { font: 13px/18px "Mulish", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #13293a; }
    button { font: inherit; cursor: pointer; }
    .fab {
      position: fixed; right: 24px; bottom: 24px; z-index: 2147483000;
      height: 52px; padding: 0 22px 0 18px; border: none; border-radius: 9999px;
      background: #0f6e7d; color: #fff; font-size: 17px; font-weight: 700;
      display: flex; align-items: center; gap: 10px; box-shadow: 0 10px 28px rgba(19, 41, 58, 0.25);
    }
    .fab:focus-visible, button:focus-visible, select:focus-visible { outline: 2px solid #0f6e7d; outline-offset: 2px; }
    .scrim { position: fixed; inset: 0; z-index: 2147483001; background: rgba(19, 41, 58, 0.4); }
    .panel {
      position: fixed; top: 40px; left: 50%; transform: translateX(-50%); z-index: 2147483002;
      width: 1000px; max-width: calc(100vw - 48px); height: 820px; max-height: calc(100vh - 80px);
      display: flex; flex-direction: column; overflow: hidden; background: #fff;
      border: 1px solid #ccd7e2; border-radius: 12px; box-shadow: 0 24px 64px rgba(19, 41, 58, 0.24);
    }
    .head { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px 12px; border-bottom: 1px solid #ccd7e2; }
    .bar { display: flex; align-items: center; gap: 8px; }
    .brand { font-weight: 700; font-size: 17px; color: #0f6e7d; }
    .brand span { color: #13293a; }
    .muted { color: #78899a; }
    .grow { flex: 1 1 auto; }
    .pill { display: flex; align-items: center; gap: 6px; padding: 1px 8px; border: 1px solid #ccd7e2; border-radius: 9999px; background: #fff; font-size: 12px; font-weight: 600; color: #13293a; }
    .pill .dot { width: 7px; height: 7px; border-radius: 9999px; background: #0f7a4d; }
    .pill.off { border-color: #c0362f; color: #c0362f; font-weight: 700; }
    .pill.off .dot { background: #c0362f; }
    .close { width: 28px; height: 28px; border: none; border-radius: 8px; background: transparent; color: #4d5c69; font-size: 18px; }
    .field { display: flex; flex-direction: column; gap: 4px; width: 360px; max-width: 100%; }
    .label { font-size: 12px; font-weight: 600; color: #4d5c69; }
    select { height: 34px; padding: 0 8px; border: 1px solid #ccd7e2; border-radius: 8px; background: #f3f6f9; font: inherit; font-weight: 600; color: #13293a; }
    .body { flex: 1 1 auto; overflow: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }
    .notice { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 40px 20px; border: 1px dashed #a9b9c9; border-radius: 12px; text-align: center; }
    .notice strong { font-size: 15px; }
    .notice span { color: #4d5c69; }
    .primary { height: 34px; padding: 0 16px; border: none; border-radius: 8px; background: #0f6e7d; color: #fff; font-weight: 700; }
    .loading { padding: 14px; border-radius: 12px; background: #f3f6f9; font-weight: 700; }
    .section { font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: #4d5c69; }
    .meta { color: #4d5c69; }
    .rows { display: flex; flex-direction: column; border: 1px solid #ccd7e2; border-radius: 10px; overflow: hidden; }
    .row { display: grid; grid-template-columns: 44px 220px 1fr auto; gap: 10px; align-items: center; padding: 8px 12px; border-top: 1px solid #e3e9ef; }
    .row:first-child { border-top: none; }
    .n { font-weight: 700; color: #4d5c69; }
    .status { font-size: 12px; font-weight: 600; padding: 1px 8px; border-radius: 9999px; white-space: nowrap; }
    .status.open { background: #f3f6f9; color: #4d5c69; }
    .status.booked { background: #e3f1ea; color: #0f7a4d; }
    .status.pending { background: #fdf0e0; color: #8f5400; }
    .status.denied { background: #fbeceb; color: #c0362f; }
    .status.past { background: transparent; color: #78899a; }
    .slots { display: flex; flex-direction: column; gap: 12px; }
    .slot { border: 1px solid #ccd7e2; border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
    .slot-head { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
    .slot-head strong { font-size: 14px; }
    .room { display: grid; grid-template-columns: 1fr 70px auto; gap: 10px; align-items: center; padding: 4px 0; border-top: 1px solid #eef2f6; }
    .tag { font-size: 11px; font-weight: 700; padding: 1px 6px; border-radius: 9999px; background: #fdf0e0; color: #8f5400; margin-left: 6px; }
    .warn { color: #8f5400; }
    .secondary { height: 30px; padding: 0 12px; border: 1px solid #ccd7e2; border-radius: 8px; background: #fff; color: #13293a; font-weight: 700; }
  `;

  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") node.className = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of children) if (c != null) node.append(c);
    return node;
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

  const state = {
    open: false, phase: "idle", base: null, error: null, items: [], selected: null, offering: null,
    search: { phase: "idle", done: 0, total: 0, results: [], error: null, outside: [], overLimit: null },
    config: null,
    buildingId: -1,
  };

  const host = el("div", { id: "dali-ems-root" });
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.append(el("style", {}, CSS));
  const root = el("div", { class: "root" });
  shadow.append(root);

  function signInButton(cls) {
    return el(
      "button",
      { type: "button", class: cls, onclick: () => state.base && window.open(`${state.base}/login`, "_blank", "noopener") },
      cls === "pill off" ? el("span", { class: "dot" }) : null,
      "Sign in to DALI OS",
    );
  }

  function header() {
    const status =
      state.phase === "signedOut"
        ? signInButton("pill off")
        : state.phase === "ready" || state.phase === "loadingOffering"
          ? el("span", { class: "pill" }, el("span", { class: "dot" }), "Connected to DALI OS")
          : null;
    const bar = el(
      "div",
      { class: "bar" },
      el("span", { class: "brand" }, "dali", el("span", {}, "."), "os"),
      el("span", { class: "muted" }, "Room booking"),
      el("span", { class: "grow" }),
      status,
      el("button", { type: "button", class: "close", "aria-label": "Close", onclick: close }, "×"),
    );
    const head = el("div", { class: "head" }, bar);
    if (state.items.length && (state.phase === "ready" || state.phase === "loadingOffering")) {
      const select = el(
        "select",
        { "aria-label": "Mini-series", onchange: (e) => pick(e.target.value) },
        ...state.items.map((item) => {
          const o = el("option", { value: item.id }, F.offeringOption(item));
          if (item.id === state.selected) o.selected = true;
          return o;
        }),
      );
      head.append(el("label", { class: "field" }, el("span", { class: "label" }, "Mini-series"), select));
    }
    return head;
  }

  function body() {
    const b = el("div", { class: "body" });
    if (state.phase === "loading") b.append(el("div", { class: "loading", role: "status" }, "Loading your mini-series from DALI OS..."));
    else if (state.phase === "signedOut") {
      b.append(
        el(
          "div",
          { class: "notice" },
          el("strong", {}, "Sign in to DALI OS to load your mini-series"),
          el("span", {}, "The extension needs your DALI OS session to read sessions and save booked rooms back."),
          signInButton("primary"),
          el("button", { type: "button", class: "primary", onclick: load }, "Try again"),
        ),
      );
    } else if (state.phase === "error") {
      b.append(
        el(
          "div",
          { class: "notice" },
          el("strong", {}, "Couldn't load from DALI OS"),
          el("span", {}, state.error),
          el("button", { type: "button", class: "primary", onclick: load }, "Try again"),
        ),
      );
    } else if (state.phase === "ready" && !state.items.length) {
      b.append(
        el(
          "div",
          { class: "notice" },
          el("strong", {}, "No mini-series to book"),
          el("span", {}, "Courses with upcoming sessions show up here."),
        ),
      );
    } else if (state.phase === "loadingOffering") {
      b.append(el("div", { class: "loading", role: "status" }, "Loading sessions..."));
    } else if (state.phase === "ready" && state.offering) {
      const o = state.offering;
      const today = F.todayYmd();
      const open = o.sessions.filter((s) => F.needsRoom(s, today)).length;
      b.append(
        el("span", { class: "section" }, "Sessions"),
        el("span", { class: "meta" }, `${o.sessions.length} sessions · ${open} to book · headcount ${o.headcount}`),
        el(
          "div",
          { class: "rows" },
          ...o.sessions.map((s, i) => {
            const st = F.sessionStatus(s, today);
            return el(
              "div",
              { class: "row" },
              el("span", { class: "n" }, `S${i + 1}`),
              el("span", {}, F.sessionWhen(s)),
              el("span", {}, s.title),
              el("span", { class: `status ${st.tone}` }, st.label),
            );
          }),
        ),
      );
      b.append(availability());
    }
    return b;
  }

  const MAX_ROOMS = 6;

  function availability() {
    const sr = state.search;
    const wrap = el("div", { class: "slots" }, el("span", { class: "section" }, "Rooms in EMS"));
    if (sr.phase === "searching") {
      wrap.append(el("div", { class: "loading", role: "status" }, `Searching EMS... ${sr.done} of ${sr.total} time slots`));
    } else if (sr.phase === "signedOut" || sr.phase === "error" || sr.phase === "noTemplate") {
      const title =
        sr.phase === "signedOut" ? "EMS session expired" : sr.phase === "noTemplate" ? "Pick a template in EMS first" : "Couldn't search EMS";
      const text =
        sr.phase === "noTemplate"
          ? "Choose a template on this EMS page, then click Search again."
          : sr.error;
      wrap.append(
        el(
          "div",
          { class: "notice" },
          el("strong", {}, title),
          el("span", {}, text),
          sr.phase === "signedOut"
            ? el("button", { type: "button", class: "primary", onclick: () => window.location.reload() }, "Refresh EMS")
            : el("button", { type: "button", class: "primary", onclick: runSearch }, "Search again"),
        ),
      );
    } else if (sr.phase === "nothing") {
      wrap.append(el("span", { class: "meta" }, "Every upcoming session already has a room."));
    }
    if (sr.phase === "done" || sr.phase === "searching" || sr.phase === "outsideOnly") {
      const c = state.config;
      if (c && c.buildings.length) {
        const select = el(
          "select",
          { "aria-label": "Building", onchange: (e) => { state.buildingId = Number(e.target.value); runSearch(); } },
          el("option", { value: "-1" }, "Any building"),
          ...c.buildings.map((b) => el("option", { value: String(b.id) }, b.label)),
        );
        select.value = String(state.buildingId);
        wrap.insertBefore(el("label", { class: "field" }, el("span", { class: "label" }, "Building"), select), wrap.children[1] || null);
      }
      if (sr.outside.length) {
        const range = [c?.firstDate, c?.lastDate].filter(Boolean).join(" to ");
        wrap.append(
          el(
            "span",
            { class: "warn" },
            `${sr.outside.length} ${sr.outside.length === 1 ? "session is" : "sessions are"} outside this template's booking dates${range ? ` (${range})` : ""}, so ${sr.outside.length === 1 ? "it isn't" : "they aren't"} searched: ${sr.outside.map((s) => F.dayLabel(s.date)).join(", ")}.`,
          ),
        );
      }
      if (sr.overLimit) {
        wrap.append(el("span", { class: "warn" }, `This template allows ${sr.overLimit} bookings per reservation, and this course has more sessions than that to book.`));
      }
    }
    if (sr.phase === "done") {
      for (const { slot, rooms } of sr.results) {
        const all = rooms.filter((r) => r.freeForAll).sort((a, b) => a.capacity - b.capacity);
        const some = rooms.filter((r) => !r.freeForAll && r.freeDates.length);
        const dates = slot.dates.length;
        const card = el(
          "div",
          { class: "slot" },
          el(
            "div",
            { class: "slot-head" },
            el("strong", {}, F.timeRange(slot.start, slot.end)),
            el("span", { class: "meta" }, `${dates} ${dates === 1 ? "date" : "dates"} · ${all.length} free for all · ${some.length} free for some`),
          ),
        );
        if (!all.length) card.append(el("span", { class: "warn" }, "No room is free for every date in this time slot."));
        for (const r of all.slice(0, MAX_ROOMS)) {
          card.append(
            el(
              "div",
              { class: "room" },
              el("span", {}, r.name, r.needsApproval ? el("span", { class: "tag" }, "Needs approval") : null),
              el("span", { class: "meta" }, `cap ${r.capacity}`),
              el("span", { class: "meta" }, r.building),
            ),
          );
        }
        wrap.append(card);
      }
      wrap.append(el("button", { type: "button", class: "secondary", onclick: runSearch }, "Search again"));
    }
    return wrap;
  }

  async function runSearch() {
    const o = state.offering;
    if (!o) return;
    const today = F.todayYmd();
    const open = o.sessions.filter((s) => F.needsRoom(s, today));
    if (!open.length) {
      state.search = { phase: "nothing", done: 0, total: 0, results: [], error: null, outside: [], overLimit: null };
      return render();
    }
    const config = E.parseTemplateRules(await readPageContext());
    if (state.offering?.id !== o.id) return;
    if (!config.ok) {
      state.config = null;
      state.search = { phase: "noTemplate", done: 0, total: 0, results: [], error: null, outside: [], overLimit: null };
      return render();
    }
    state.config = config;
    if (!config.buildings.some((b) => b.id === state.buildingId)) state.buildingId = -1;
    const { inWindow, outside, overLimit } = E.splitByWindow(open, config);
    const slots = E.groupSlots(inWindow);
    const id = o.id;
    state.search = { phase: slots.length ? "searching" : "outsideOnly", done: 0, total: slots.length, results: [], error: null, outside, overLimit };
    render();
    if (!slots.length) return;
    try {
      for (const slot of slots) {
        const result = await E.searchSlot(ems, config, slot, {
          headcount: o.headcount,
          buildingId: state.buildingId,
          defaultSetupTypeId: config.defaultSetupTypeId,
        });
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
            el("span", { "aria-hidden": "true" }, "◷"),
            el("span", {}, "Book rooms from DALI OS"),
          ),
        );
      }
      return;
    }
    root.append(
      el("div", { class: "scrim", onclick: close }),
      el("aside", { class: "panel", role: "dialog", "aria-modal": "true", "aria-label": "Book rooms from DALI OS" }, header(), body()),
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
    state.phase = "ready";
    if (!state.items.some((i) => i.id === state.selected)) state.selected = state.items[0]?.id ?? null;
    if (state.selected) return pick(state.selected);
    render();
  }

  async function pick(id) {
    state.selected = id;
    state.offering = null;
    state.search = { phase: "idle", done: 0, total: 0, results: [], error: null, outside: [], overLimit: null };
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
