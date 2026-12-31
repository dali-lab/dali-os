import { describe, expect, it } from "vitest";
import { NO_MATCH, eventReason, matchPerson, rankMatches, type Match, type MatchPerson, type MatchTerm, type MatchViewer } from "../community-match";

const SEASONS = { W: 1, S: 2, X: 3, F: 4 } as const;
const term = (code: string): MatchTerm => ({
  code,
  sortKey: (2000 + Number(code.slice(0, 2))) * 10 + SEASONS[code[2] as keyof typeof SEASONS],
});
const on = (name: string, ...codes: string[]) => codes.map((c) => ({ id: name.toLowerCase(), name, term: term(c) }));

const person = (over: Partial<MatchPerson> = {}): MatchPerson => ({
  id: "p",
  isStudent: false,
  classYear: null,
  projects: [],
  coreTerms: [],
  domains: [],
  majors: [],
  hometown: null,
  spot: null,
  openToCoffeeChats: false,
  activity: null,
  ...over,
});

const NOW_TERM = term("26F").sortKey;
const match = (p: Partial<MatchPerson>, v: Partial<MatchViewer> = {}, share: Record<string, number> = {}) =>
  matchPerson(person(p), person({ id: "viewer", ...v }), new Map(Object.entries(share)), NOW_TERM);

const boston = { label: "Boston, MA", lat: 42.36, lng: -71.06 };
const cambridge = { label: "Cambridge, MA", lat: 42.37, lng: -71.11 };

describe("matchPerson reasons", () => {
  const cases: [string, Partial<MatchPerson>, Partial<MatchViewer>, string | null][] = [
    ["the same project in the same term", { projects: on("Evergreen", "24F", "25W") }, { projects: on("Evergreen", "24F", "25W") }, "You worked on Evergreen together, 25W"],
    ["the same project at another time", { projects: on("Evergreen", "23S") }, { projects: on("Evergreen", "25F") }, "Also on Evergreen, 23S"],
    ["Core in the same term", { coreTerms: [term("25W")] }, { coreTerms: [term("25W"), term("25S")] }, "On Core with you, 25W"],
    ["the same class", { classYear: 2020 }, { classYear: 2020 }, "Your class"],
    ["a class a year apart", { classYear: 2021 }, { classYear: 2020 }, "One class year apart"],
    ["one lab term in common", { projects: on("Atlas", "24F") }, { projects: on("Beacon", "24F") }, "In the lab with you, 24F"],
    ["several lab terms in common", { projects: on("Atlas", "24F", "25W", "25S") }, { projects: on("Beacon", "24F", "25W"), coreTerms: [term("25S")] }, "In the lab with you, 24F to 25S"],
    ["a domain", { domains: ["Design"] }, { domains: ["Design"] }, "Also in Design"],
    ["an alum's major, whatever the case", { majors: [" computer  Science"] }, { majors: ["Computer Science"] }, "Also studied computer  Science"],
    ["a student's major", { majors: ["Art"], isStudent: true }, { majors: ["Art"] }, "Also studying Art"],
    ["a hometown", { hometown: "Seattle, WA" }, { hometown: "seattle, wa" }, "Also from Seattle, WA"],
    ["a nearby city", { spot: cambridge }, { spot: boston }, "Near you in Cambridge, MA"],
    ["nothing", { classYear: 2010, hometown: "Oslo", majors: ["Art"] }, { classYear: 2020, hometown: "Rome", majors: ["Math"] }, null],
    ["blank hometowns and majors", { hometown: " ", majors: [""] }, { hometown: " ", majors: [""] }, null],
  ];
  it.each(cases)("names %s", (_name, p, v, reason) => {
    expect(match(p, v).reason).toBe(reason);
  });

  it("shows the strongest thing in common", () => {
    const shared = { classYear: 2020, domains: ["Design"], projects: on("Evergreen", "24F") };
    expect(match(shared, shared).reason).toBe("You worked on Evergreen together, 24F");
  });

  it("prefers the rarer of two shared domains", () => {
    const domains = { domains: ["Development", "Design"] };
    expect(match(domains, domains, { Development: 0.6, Design: 0.1 }).reason).toBe("Also in Design");
  });
});

describe("matchPerson scores", () => {
  const everything = {
    classYear: 2020,
    domains: ["Design"],
    majors: ["Art"],
    hometown: "Oslo",
    spot: boston,
    openToCoffeeChats: true,
    activity: "today" as const,
  };

  it("never ranks shared background above having worked together", () => {
    const viewer = { ...everything, isStudent: true, projects: [...on("Evergreen", "25F"), ...on("Atlas", "24F")], coreTerms: [term("24W")] };
    const background = match({ ...everything, projects: on("Evergreen", "25S", "24F") }, viewer).score;
    expect(match({ isStudent: true, projects: on("Atlas", "24F") }, viewer).score).toBeGreaterThan(background);
    expect(match({ isStudent: true, coreTerms: [term("24W")] }, viewer).score).toBeGreaterThan(background);
  });

  it("scores more terms together higher", () => {
    const viewer = { projects: on("Evergreen", "24F", "25W") };
    expect(match({ projects: on("Evergreen", "24F", "25W") }, viewer).score).toBeGreaterThan(
      match({ projects: on("Evergreen", "24F") }, viewer).score,
    );
  });

  it("scores a smaller gap on the same project higher", () => {
    const viewer = { projects: on("Evergreen", "25F") };
    expect(match({ projects: on("Evergreen", "25S") }, viewer).score).toBeGreaterThan(
      match({ projects: on("Evergreen", "20S") }, viewer).score,
    );
  });

  it("counts several shared things above one", () => {
    const viewer = { classYear: 2020, domains: ["Design"] };
    expect(match({ classYear: 2020, domains: ["Design"] }, viewer).score).toBeGreaterThan(match({ classYear: 2020 }, viewer).score);
  });

  it("puts current teammates and current Core below past ones, and says so", () => {
    const viewer = { projects: on("Evergreen", "25F", "26F"), coreTerms: [term("26F")], classYear: 2027 };
    const past = match({ projects: on("Evergreen", "25F") }, viewer);
    const teammate = match({ projects: on("Evergreen", "25F", "26F") }, viewer);
    const core = match({ coreTerms: [term("26F")] }, viewer);
    expect(teammate.reason).toBe("On Evergreen with you now");
    expect(core.reason).toBe("On Core with you now");
    const classmate = match({ classYear: 2027 }, viewer).score;
    expect(past.score).toBeGreaterThan(classmate);
    expect(core.score).toBeLessThan(past.score);
    expect(teammate.score).toBeLessThan(past.score / 2);
    expect(teammate.strength).toBeGreaterThan(past.strength);
  });

  it("ignores terms that haven't started", () => {
    const future = { projects: on("Evergreen", "27W") };
    expect(match(future, future)).toEqual(NO_MATCH);
  });

  it("lifts alumni for students, but not for other alumni", () => {
    const shared = { domains: ["Design"] };
    const alum = (viewerIsStudent: boolean) => match(shared, { ...shared, isStudent: viewerIsStudent }).score;
    const student = match({ ...shared, isStudent: true }, { ...shared, isStudent: true }).score;
    expect(alum(true)).toBeGreaterThan(student);
    expect(alum(false)).toBe(student);
  });

  it("lifts people open to a chat or active, only when something is shared", () => {
    const friendly = { openToCoffeeChats: true, activity: "week" as const };
    expect(match(friendly, { isStudent: true }).score).toBe(0);
    expect(match({ classYear: 2020, ...friendly }, { classYear: 2020 }).score).toBeGreaterThan(
      match({ classYear: 2020 }, { classYear: 2020 }).score,
    );
  });
});

describe("eventReason", () => {
  const m = (over: Partial<Match> = {}): Match => ({ ...NO_MATCH, ...over });
  const worked = m({ workedTogether: true, reason: "You worked on Evergreen together, 25F", group: "project:e" });
  const classmate = m({ reason: "Your class", group: "class" });
  const sam = (match: Match) => ({ firstName: "Sam", match });

  it("leads with a host you worked with", () => {
    expect(eventReason({ host: sam(worked), guests: [worked], nearViewer: true })).toBe(
      "Sam is hosting · You worked on Evergreen together, 25F",
    );
  });

  it("then counts guests you worked with, and nobody else", () => {
    expect(eventReason({ host: sam(classmate), guests: [worked, classmate, m()], nearViewer: true })).toBe("1 person you worked with is going");
    expect(eventReason({ host: null, guests: [worked, worked], nearViewer: false })).toBe("2 people you worked with are going");
  });

  it("then says it is near you, then what else you share with the host", () => {
    expect(eventReason({ host: sam(classmate), guests: [classmate], nearViewer: true })).toBe("Near you");
    expect(eventReason({ host: sam(classmate), guests: [], nearViewer: false })).toBe("Sam is hosting · Your class");
  });

  it("says nothing for a stranger's event, or because the host lives nearby", () => {
    expect(eventReason({ host: sam(m()), guests: [m()], nearViewer: false })).toBeNull();
    expect(eventReason({ host: sam(m({ reason: "Near you in Boston, MA", group: "nearby" })), guests: [], nearViewer: false })).toBeNull();
  });
});

describe("rankMatches", () => {
  const DAY = new Date("2026-11-09T12:00:00Z");
  const item = (id: string, over: Partial<Match> = {}) => ({
    id,
    match: { score: 5, reason: "Your class", group: id, overlapped: true, workedTogether: false, strength: 5, ...over },
  });
  const ids = (items: ReturnType<typeof item>[], viewer = "v", day = DAY) => rankMatches(items, viewer, day).map((i) => i.id);

  it("puts higher scores first and people with nothing shared last", () => {
    expect(ids([item("none", { score: 0, reason: null }), item("low", { score: 2 }), item("high", { score: 9 })])).toEqual(["high", "low", "none"]);
  });

  it("keeps tied people in one order all day, and changes it the next day and per viewer", () => {
    const tied = Array.from({ length: 20 }, (_, i) => item(`u${i}`));
    const today = ids(tied);
    expect(ids([...tied].reverse(), "v", new Date("2026-11-09T22:00:00Z"))).toEqual(today);
    expect(ids(tied, "v", new Date("2026-11-10T12:00:00Z"))).not.toEqual(today);
    expect(ids(tied, "w")).not.toEqual(today);
    expect([...today].sort()).toEqual(tied.map((t) => t.id).sort());
  });

  it("gives every fifth place to someone new until they run out", () => {
    const met = Array.from({ length: 12 }, (_, i) => item(`met${i}`, { score: 50 - i }));
    const fresh = [item("new0", { score: 2, overlapped: false }), item("new1", { score: 1, overlapped: false })];
    const order = ids([...met, ...fresh]);
    expect(order.indexOf("new0")).toBe(4);
    expect(order.indexOf("new1")).toBe(9);
    expect(order).toHaveLength(14);
  });

  it("breaks up a run about one project when someone else is close in score", () => {
    const team = Array.from({ length: 5 }, (_, i) => item(`team${i}`, { score: 14 - i / 10, group: "project:x" }));
    expect(ids([...team, item("other", { score: 8 })]).indexOf("other")).toBe(3);
    expect(ids([...team, item("weak", { score: 1 })]).indexOf("weak")).toBe(5);
  });
});
