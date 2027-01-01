import { beforeEach, describe, expect, it, vi } from "vitest";

const { getJwt, peopleByNetId } = vi.hoisted(() => ({ getJwt: vi.fn(), peopleByNetId: vi.fn() }));
vi.mock("~/lib/dartmouth-jwt", () => ({ getDartmouthJwt: getJwt }));
vi.mock("~/lib/dartmouth-people", () => ({ peopleByNetId }));

import {
  toCourseInfo,
  fetchCourseInfos,
  COURSE_BATCH,
  fetchSectionTypes,
  fetchTermSections,
  SectionsNotFoundError,
  htmlToPlainText,
  isSyncedSection,
  loadTermOfferings,
  sectionToOffering,
  type DartmouthSection,
  type MapContext,
  type SectionSession, crosslistLabel } from "~/lib/dartmouth-sections.server";

const NOW = new Date("2026-12-18T12:00:00Z");
const TERM_START = "2027-01-05T05:00:00Z";
const TERM_END = "2027-03-09T05:00:00Z";

const ctx = (over: Partial<MapContext> = {}): MapContext => ({
  termId: "t1",
  sisTerm: "202701",
  now: NOW,
  sectionTypes: new Map([["L", "Lecture"]]),
  courses: new Map(),
  courseSyncedAt: new Map(),
  names: new Map(),
  ...over,
});

const session = (over: Partial<SectionSession> = {}): SectionSession => ({
  start_date: TERM_START,
  end_date: TERM_END,
  local_begin_time: "10:10:00",
  local_end_time: "11:15:00",
  class_days: [{ id: "M" }, { id: "W" }, { id: "F" }],
  is_x_session: false,
  location: { building: { code: "ROCKFL", name: "Rockefeller" }, room: "209" },
  ...over,
});

const section = (over: Partial<DartmouthSection> = {}): DartmouthSection => ({
  id: "HSE.180.01-202701-HE-10102",
  name: "Data Visual & Stat Graphics",
  subject_id: "HSE",
  course_number: "180",
  section_number: "01",
  crn: "10102",
  course_id: "HSE.180-202506",
  start_date: TERM_START,
  end_date: TERM_END,
  enroll_limit: 29,
  type_id: "L",
  instructors: [{ netid: "f0027m2", is_primary: true }],
  term: { sis_term_code: "202701", sis_ptrm_code: "U" },
  crosslist: null,
  schedule: { type_id: "10", sessions: [session(), session({ is_x_session: true, class_days: [{ id: "R" }], local_begin_time: "12:15:00", local_end_time: "13:05:00" })] },
  ...over,
});

describe("sectionToOffering", () => {
  it("maps an undergrad period section with its main block and x-hour", () => {
    const row = sectionToOffering(section(), ctx())!;
    expect(row).toMatchObject({
      termId: "t1",
      sisTerm: "202701",
      crn: "10102",
      subject: "HSE",
      number: "180",
      section: "01",
      title: "Data Visual & Stat Graphics",
      shortTitle: "Data Visual & Stat Graphics",
      level: "Undergrad",
      sectionType: "Lecture",
      periodCode: "10",
      building: "Rockefeller",
      room: "209",
      enrollLimit: 29,
      searchText: "hse 180 data visual & stat graphics",
    });
    expect(row.sessions).toEqual([
      { days: [1, 3, 5], startMin: 610, endMin: 675, isXHour: false, building: "Rockefeller", room: "209", startDate: TERM_START, endDate: TERM_END },
      { days: [4], startMin: 735, endMin: 785, isXHour: true, building: "Rockefeller", room: "209", startDate: TERM_START, endDate: TERM_END },
    ]);
    expect(row.periodText).toBe("MWF 10:10-11:15, Th 12:15-1:05 (x-hour)");
    expect(row.startDate).toEqual(new Date(TERM_START));
  });

  it("orders the main block first when the x-hour session comes first", () => {
    const sessions = [session({ is_x_session: true, class_days: [{ id: "R" }] }), session()];
    const row = sectionToOffering(section({ schedule: { type_id: "10", sessions } }), ctx())!;
    expect(row.sessions.map((s) => s.isXHour)).toEqual([false, true]);
  });

  it("aliases the TA period to 10A", () => {
    const row = sectionToOffering(section({ schedule: { type_id: "TA", sessions: [session({ class_days: [{ id: "T" }, { id: "R" }] })] } }), ctx())!;
    expect(row.periodCode).toBe("10A");
  });

  it("keeps an arranged section without meetings", () => {
    const sessions = [session({ class_days: [], local_begin_time: null, local_end_time: null, is_x_session: true, location: null })];
    const row = sectionToOffering(section({ schedule: { type_id: "AR", sessions } }), ctx())!;
    expect(row).toMatchObject({ periodCode: "AR", periodText: null, building: null, room: null });
    expect(row.sessions).toEqual([]);
  });

  it("handles a null schedule", () => {
    const row = sectionToOffering(section({ schedule: null }), ctx())!;
    expect(row).toMatchObject({ periodCode: null, sessions: [] });
  });

  it("lists crosslisted sections other than itself", () => {
    const row = sectionToOffering(
      section({ crosslist: { sections: [{ id: "HSE.180.01-202701-HE-10102" }, { id: "QBS.180.01-202701-G-11873" }] } }),
      ctx(),
    )!;
    expect(row.crosslist).toBe("QBS 180.01");
    expect(row.crosslistIds).toEqual(["QBS.180.01-202701-G-11873"]);
  });

  it("leaves the room empty when no session has a location", () => {
    const sessions = [session({ location: null })];
    const row = sectionToOffering(section({ schedule: { type_id: "10", sessions } }), ctx())!;
    expect(row).toMatchObject({ building: null, room: null });
    expect(row.sessions[0]).toMatchObject({ building: null, room: null });
  });

  it("falls back to the building code and keeps a room-only location", () => {
    const sessions = [session({ location: { building: { code: "ROCKFL", name: null }, room: null } })];
    const row = sectionToOffering(section({ schedule: { type_id: "10", sessions } }), ctx())!;
    expect(row.building).toBe("ROCKFL");
  });

  it("keeps a grad section's own dates", () => {
    const row = sectionToOffering(
      section({
        term: { sis_term_code: "202701", sis_ptrm_code: "G" },
        start_date: "2027-01-12T05:00:00Z",
        end_date: "2027-02-23T05:00:00Z",
        schedule: { type_id: null, sessions: [session({ start_date: "2027-01-12T05:00:00Z", end_date: "2027-02-23T05:00:00Z" })] },
      }),
      ctx(),
    )!;
    expect(row.level).toBe("Grad");
    expect(row.startDate).toEqual(new Date("2027-01-12T05:00:00Z"));
    expect(row.endDate).toEqual(new Date("2027-02-23T05:00:00Z"));
    expect(row.sessions[0]).toMatchObject({ startDate: "2027-01-12T05:00:00Z", endDate: "2027-02-23T05:00:00Z" });
  });

  it("treats a 999 enroll limit as unlimited", () => {
    expect(sectionToOffering(section({ enroll_limit: 999 }), ctx())!.enrollLimit).toBeNull();
    expect(sectionToOffering(section({ enroll_limit: null }), ctx())!.enrollLimit).toBeNull();
  });

  it("uses the course's full title, description and distributives when known", () => {
    const row = sectionToOffering(
      section(),
      ctx({
        courses: new Map([
          [
            "HSE.180-202506",
            { fullTitle: "Data Visualization and Statistical Graphics", description: "Learn plots.", prerequisites: "HSE 10", distributives: ["QDS", "TAS"], worldCulture: "W" },
          ],
        ]),
        courseSyncedAt: new Map([["HSE.180-202506", NOW]]),
      }),
    )!;
    expect(row).toMatchObject({
      title: "Data Visualization and Statistical Graphics",
      shortTitle: "Data Visual & Stat Graphics",
      description: "Learn plots.",
      prerequisites: "HSE 10",
      distributive: "QDS, TAS",
      distributives: ["QDS", "TAS"],
      worldCulture: "W",
      courseSyncedAt: NOW,
    });
    expect(row.searchText).toBe("hse 180 data visualization and statistical graphics data visual & stat graphics");
  });

  it("names instructors, primary first, falling back to the netid", () => {
    const row = sectionToOffering(
      section({ instructors: [{ netid: "a1", is_primary: false }, { netid: "b2", is_primary: true }] }),
      ctx({ names: new Map([["b2", "Ada Lovelace"]]) }),
    )!;
    expect(row.instructors).toEqual([
      { netid: "b2", name: "Ada Lovelace", isPrimary: true },
      { netid: "a1", name: null, isPrimary: false },
    ]);
    expect(row.instructor).toBe("Ada Lovelace, a1");
  });

  it("drops professional levels and sections without a CRN", () => {
    expect(sectionToOffering(section({ term: { sis_term_code: "202701", sis_ptrm_code: "E" } }), ctx())).toBeNull();
    expect(sectionToOffering(section({ crn: null }), ctx())).toBeNull();
  });
});

describe("isSyncedSection", () => {
  it("keeps only U and G", () => {
    const of = (ptrm: string) => isSyncedSection(section({ term: { sis_term_code: "202701", sis_ptrm_code: ptrm } }));
    expect([of("U"), of("G"), of("E"), of("HE"), of("2")]).toEqual([true, true, false, false, false]);
  });
});

const json = (body: unknown, headers: Record<string, string> = {}, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

beforeEach(() => {
  vi.restoreAllMocks();
  getJwt.mockReset().mockResolvedValue("jwt-1");
  peopleByNetId.mockReset();
});

describe("fetchTermSections", () => {
  it("follows relative X-Next-Page headers and stops when there is none", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json([{ id: "a" }], { "X-Next-Page": "/api/academic/sections?page=2&pagesize=1000" }))
      .mockResolvedValueOnce(json([{ id: "b" }]));

    const out = await fetchTermSections("202701");

    expect(out.map((s) => s.id)).toEqual(["a", "b"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = String(fetchMock.mock.calls[0][0]);
    expect(first).toContain("https://api.dartmouth.edu/api/academic/sections?");
    expect(first).toContain("term.sis_term_code=202701");
    expect(first).toContain("is_active=true");
    expect(first).toContain("pagesize=1000");
    expect(String(fetchMock.mock.calls[1][0])).toBe("https://api.dartmouth.edu/api/academic/sections?page=2&pagesize=1000");
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer jwt-1" });
  });

  it("refuses to follow a next page on another host", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json([{ id: "a" }], { "X-Next-Page": "https://evil.example/x" }));
    await expect(fetchTermSections("202701")).rejects.toThrow("refusing to follow");
  });

  it("throws on an HTTP error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json({}, {}, 500));
    await expect(fetchTermSections("202701")).rejects.toThrow("returned 500");
  });

  it("returns no sections when Dartmouth has not published the term", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json({}, {}, 404));
    await expect(fetchTermSections("202706")).resolves.toEqual([]);
  });

  it("throws on a 404 after the first page", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json([{ id: "a" }], { "X-Next-Page": "/api/academic/sections?page=2" }))
      .mockResolvedValueOnce(json({}, {}, 404));
    const err = await fetchTermSections("202701").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SectionsNotFoundError);
    expect(err).toHaveProperty("message", "Dartmouth sections returned 404");
  });
});

describe("fetchSectionTypes", () => {
  it("maps ids to names", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json([{ id: "L", name: "Lecture" }, { id: "B", name: "Lab" }]));
    expect(await fetchSectionTypes()).toEqual(new Map([["L", "Lecture"], ["B", "Lab"]]));
  });
});

describe("course enrichment", () => {
  it("strips HTML to plain text", () => {
    expect(htmlToPlainText("<p>Intro &amp; more<br/>Second&nbsp;line</p><ul><li>One</li></ul>")).toBe("Intro & more\nSecond line\nOne");
  });

  it("parses a course", () => {
    expect(
      toCourseInfo({
        orc_title: " Full Title ",
        orc_description: "<p>About it.</p>",
        prerequisites: "COSC 1",
        distributives: [{ id: "VTAS" }, { id: "WHCA" }, { id: "WII" }],
        culture_options: [{ id: "VW" }, { id: "VNW" }],
      }),
    ).toEqual({
      fullTitle: "Full Title",
      description: "About it.",
      prerequisites: "COSC 1",
      distributives: ["TAS"],
      worldCulture: "W, NW",
    });
  });

  it("leaves missing course fields empty", () => {
    expect(toCourseInfo({})).toEqual({
      fullTitle: null,
      description: null,
      prerequisites: null,
      distributives: [],
      worldCulture: null,
    });
  });

  it("asks for courses in batches with the id IN filter", async () => {
    const ids = Array.from({ length: COURSE_BATCH + 5 }, (_, i) => `C.${i}-202701`);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const u = new URL(String(url));
      const asked = (u.searchParams.get("id") ?? "").replace(/^\|/, "").split(",");
      return json(asked.map((id) => ({ id, orc_title: `Title ${id}` })));
    });
    const out = await fetchCourseInfos(ids);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = new URL(String(fetchMock.mock.calls[0][0]));
    expect(first.pathname).toBe("/api/academic/courses");
    expect(first.searchParams.get("id")).toBe(`|${ids.slice(0, COURSE_BATCH).join(",")}`);
    expect(first.searchParams.get("pagesize")).toBe(String(COURSE_BATCH));
    expect(out.found.size).toBe(ids.length);
    expect(out.found.get("C.3-202701")?.fullTitle).toBe("Title C.3-202701");
    expect(out.failed).toBe(0);
  });

  it("counts a failed batch without throwing and marks missing courses as looked up", async () => {
    const ids = Array.from({ length: COURSE_BATCH + 2 }, (_, i) => `C.${i}-202701`);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const asked = (new URL(String(url)).searchParams.get("id") ?? "").replace(/^\|/, "").split(",");
      if (asked.length === 2) return json({}, {}, 500);
      return json([{ id: asked[0], orc_title: "Only one" }]);
    });
    const out = await fetchCourseInfos(ids);
    expect(out.failed).toBe(2);
    expect(out.attempted.size).toBe(COURSE_BATCH);
    expect(out.found.size).toBe(1);
    expect(out.attempted.has(ids[1])).toBe(true);
    expect(out.found.has(ids[1])).toBe(false);
  });
});

describe("loadTermOfferings", () => {
  const known = () => ({ names: new Map<string, string>(), courses: new Map() });

  function route(handlers: Record<string, () => Response>) {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const u = String(url);
      const key = Object.keys(handlers).find((k) => u.includes(k));
      if (!key) throw new Error(`unexpected ${u}`);
      return handlers[key]();
    });
  }

  it("filters levels, dedupes by CRN and enriches from courses and people", async () => {
    route({
      "/api/academic/sections": () =>
        json([
          section(),
          section({ id: "dup" }),
          section({ crn: "20000", term: { sis_term_code: "202701", sis_ptrm_code: "E" } }),
          section({ crn: "30000", term: { sis_term_code: "202609", sis_ptrm_code: "U" } }),
        ]),
      "/api/academic/section_types": () => json([{ id: "L", name: "Lecture" }]),
      "/api/academic/courses?": () => json([{ id: "HSE.180-202506", orc_title: "Full", distributives: [{ id: "QDS" }] }]),
    });
    peopleByNetId.mockResolvedValue({ name: "Ada Lovelace" });

    const out = await loadTermOfferings("t1", "202701", NOW, known());

    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({ title: "Full", sectionType: "Lecture", distributives: ["QDS"], courseSyncedAt: NOW });
    expect(out.rows[0].instructors[0].name).toBe("Ada Lovelace");
  });

  it("keeps sections when course and people lookups fail", async () => {
    route({
      "/api/academic/sections": () => json([section()]),
      "/api/academic/section_types": () => json({}, {}, 500),
      "/api/academic/courses?": () => json({}, {}, 500),
    });
    peopleByNetId.mockRejectedValue(new Error("people down"));

    const out = await loadTermOfferings("t1", "202701", NOW, known());

    expect(out.courseLookupsFailed).toBe(1);
    expect(out.nameLookupsFailed).toBe(1);
    expect(out.rows[0]).toMatchObject({
      title: "Data Visual & Stat Graphics",
      sectionType: "L",
      instructor: "f0027m2",
      courseSyncedAt: null,
    });
  });

  it("reuses fresh known course data and names instead of refetching", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("/api/academic/sections")) return json([section()]);
      if (u.includes("section_types")) return json([]);
      throw new Error(`unexpected ${u}`);
    });
    const syncedAt = new Date("2026-12-17T12:00:00Z");

    const out = await loadTermOfferings("t1", "202701", NOW, {
      names: new Map([["f0027m2", "Ada Lovelace"]]),
      courses: new Map([
        ["HSE.180-202506", { syncedAt, info: { fullTitle: "Known", description: null, prerequisites: null, distributives: [], worldCulture: null } }],
      ]),
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(peopleByNetId).not.toHaveBeenCalled();
    expect(out.rows[0]).toMatchObject({ title: "Known", courseSyncedAt: syncedAt });
    expect(out.rows[0].instructor).toBe("Ada Lovelace");
  });

  it("refetches stale course data and keeps the old copy when the refetch fails", async () => {
    route({
      "/api/academic/sections": () => json([section()]),
      "/api/academic/section_types": () => json([]),
      "/api/academic/courses?": () => json({}, {}, 500),
    });
    peopleByNetId.mockResolvedValue(null);
    const syncedAt = new Date("2026-11-01T12:00:00Z");

    const out = await loadTermOfferings("t1", "202701", NOW, {
      names: new Map(),
      courses: new Map([
        ["HSE.180-202506", { syncedAt, info: { fullTitle: "Old title", description: null, prerequisites: null, distributives: [], worldCulture: null } }],
      ]),
    });

    expect(out.courseLookupsFailed).toBe(1);
    expect(out.rows[0]).toMatchObject({ title: "Old title", courseSyncedAt: syncedAt });
  });
});

describe("crosslistLabel", () => {
  it("reads subject, number and section from a section id", () => {
    expect(crosslistLabel("AAAS.014.01-202001-U-10745")).toBe("AAAS 14.01");
  });

  it("keeps a course number that has its own dot", () => {
    expect(crosslistLabel("HIST.05.01.01-202001-U-10743")).toBe("HIST 5.01.01");
  });

  it("returns null for an id it can't read", () => {
    expect(crosslistLabel("nonsense")).toBeNull();
  });
});
