import { describe, it, expect } from "vitest";
import {
  buildLinkChips,
  buildSchedule,
  buildWhatsNew,
  figmaLabel,
  hostLabel,
  membersByPerson,
  pickOverviewTeam,
  repoLabel,
  termProgress,
} from "../overview";

const none = { deploymentUrl: null, slackChannelName: null, slackChannelId: null, repoUrls: [], figmaUrls: [], links: [] };

describe("buildLinkChips", () => {
  it("puts added links before repositories and uses the names a team gave", () => {
    const repo = "https://github.com/dali-lab/api";
    const chips = buildLinkChips({
      ...none,
      deploymentUrl: "https://a.org",
      repoUrls: [repo],
      links: [
        { id: "l1", url: "https://www.brand.org/x", label: "Brand guide", renames: false },
        { id: "l2", url: repo, label: "Server", renames: true },
        { id: "l3", url: "https://github.com/dali-lab/gone", label: "Old", renames: true },
      ],
    });
    expect(chips.map((c) => [c.kind, c.label, c.meta])).toEqual([
      ["deployment", "Live site", "a.org"],
      ["added", "Brand guide", "brand.org"],
      ["repo", "Server", "GitHub"],
    ]);
    expect(chips[1]!.linkId).toBe("l1");
  });

  it("shows nothing when no link is filled in", () => {
    expect(buildLinkChips(none)).toEqual([]);
  });

  it("calls the deployment the live site and gives its host without protocol, www or path", () => {
    const [chip] = buildLinkChips({ ...none, deploymentUrl: "https://www.trails.dali.app/map?x=1" });
    expect(chip).toMatchObject({ kind: "deployment", label: "Live site", meta: "trails.dali.app", href: "https://www.trails.dali.app/map?x=1" });
  });

  it("labels Slack with the channel name and links through the channel id", () => {
    const [chip] = buildLinkChips({ ...none, slackChannelName: "proj-trails", slackChannelId: "C123" });
    expect(chip).toMatchObject({
      kind: "slack",
      label: "#proj-trails",
      href: "https://slack.com/app_redirect?channel=C123",
    });
  });

  it("keeps a Slack chip without a link when the channel id is unknown", () => {
    const [chip] = buildLinkChips({ ...none, slackChannelName: "proj-trails" });
    expect(chip.href).toBeNull();
  });

  it("labels each repository by its name", () => {
    const chips = buildLinkChips({
      ...none,
      repoUrls: ["https://github.com/dali-lab/trails-app", "https://github.com/dali-lab/trails-api.git/"],
    });
    expect(chips.map((c) => [c.kind, c.label])).toEqual([
      ["repo", "trails-app"],
      ["repo", "trails-api"],
    ]);
  });

  it("labels Figma files by their slug and falls back to Figma", () => {
    const chips = buildLinkChips({
      ...none,
      figmaUrls: ["https://www.figma.com/design/AbC123/Field-app-designs?node-id=1", "https://www.figma.com/file/AbC123"],
    });
    expect(chips.map((c) => c.label)).toEqual(["Field app designs", "Figma"]);
  });

  it("orders deployment, Slack, Figma, then repositories", () => {
    const chips = buildLinkChips({
      deploymentUrl: "https://a.dev",
      slackChannelName: "x",
      slackChannelId: null,
      repoUrls: ["https://github.com/o/r"],
      figmaUrls: ["https://figma.com/design/k/n"],
      links: [],
    });
    expect(chips.map((c) => c.kind)).toEqual(["deployment", "slack", "figma", "repo"]);
  });
});

describe("label helpers", () => {
  it("falls back to the raw text for an unparseable URL", () => {
    expect(hostLabel("not a url/")).toBe("not a url");
    expect(repoLabel("owner/repo")).toBe("repo");
    expect(figmaLabel("nonsense")).toBe("Figma");
  });
});

describe("pickOverviewTeam", () => {
  const t = (code: string, sortKey: number) => ({ code, sortKey, members: [] as string[] });
  const teams = [t("27S", 6), t("26F", 4), t("26X", 3)];

  it("returns an empty pick with no teams", () => {
    expect(pickOverviewTeam([], { code: "27W", sortKey: 5 })).toEqual({ team: null, note: null, past: [] });
  });

  it("shows the current term's team with no note", () => {
    const pick = pickOverviewTeam([t("27W", 5), ...teams], { code: "27W", sortKey: 5 });
    expect(pick.team?.code).toBe("27W");
    expect(pick.note).toBeNull();
    expect(pick.past.map((p) => p.code)).toEqual(["27S", "26F", "26X"]);
  });

  it("falls back to the latest staffed term before the current one", () => {
    const pick = pickOverviewTeam(teams, { code: "27W", sortKey: 5 });
    expect(pick.team?.code).toBe("26F");
    expect(pick.note).toBe("Showing 26F. Nobody is staffed for 27W yet.");
    expect(pick.past.map((p) => p.code)).toEqual(["27S", "26X"]);
  });

  it("uses the newest team when every staffed term is later than the current one", () => {
    const pick = pickOverviewTeam([t("27S", 6)], { code: "27W", sortKey: 5 });
    expect(pick.team?.code).toBe("27S");
    expect(pick.note).toBe("Showing 27S. Nobody is staffed for 27W yet.");
  });

  it("shows the newest team with no note when there is no current term", () => {
    const pick = pickOverviewTeam(teams, null);
    expect(pick.team?.code).toBe("27S");
    expect(pick.note).toBeNull();
  });
});

describe("membersByPerson", () => {
  const row = (userId: string, domain: string, level = "P1") => ({ userId, domain, level });

  it("lists a person once with every role, and marks a mentor in any of them", () => {
    const people = membersByPerson([row("a", "Developer"), row("b", "Design"), row("a", "Product", "P3"), row("a", "Developer")]);
    expect(people.map((p) => [p.userId, p.roles, p.isMentor])).toEqual([
      ["a", "Developer, Product", true],
      ["b", "Design", false],
    ]);
  });
});

describe("termProgress", () => {
  const planned = [{ sortKey: 4 }, { sortKey: 5 }, { sortKey: 6 }];

  it("counts the current term among the planned ones", () => {
    expect(termProgress(planned, 3, { sortKey: 5 })).toBe("2 of 3");
    expect(termProgress(planned, 3, { sortKey: 9 })).toBe("3 of 3");
  });

  it("uses the longer of the planned terms and the terms required", () => {
    expect(termProgress(planned, 4, { sortKey: 4 })).toBe("1 of 4");
    expect(termProgress(planned, 1, { sortKey: 4 })).toBe("1 of 3");
  });

  it("says when the project hasn't started", () => {
    expect(termProgress(planned, 3, { sortKey: 1 })).toBe("3 terms, not started");
    expect(termProgress([], 1, null)).toBe("1 term, not started");
  });
});

describe("buildSchedule", () => {
  const DAY = 86_400_000;
  const monday = Date.UTC(2027, 0, 4);
  const sprint = (number: number, startsOn: number) => ({ number, startsOn, endsOn: startsOn + 6 * DAY, dueDefault: startsOn + 6 * DAY });
  const progress = (over = {}) =>
    ({
      anchor: "Monday",
      todayMs: monday,
      terms: [{ id: "t", code: "27W", runs: true, startMs: monday, endMs: monday + 20 * DAY, sprints: [sprint(1, monday), sprint(2, monday + 7 * DAY)] }],
      ...over,
    }) as never;
  const meeting = (over = {}) => ({
    key: "m1",
    title: "Stand-up",
    isPartner: false,
    startsAt: "2027-01-07T21:00:00.000Z",
    endsAt: "2027-01-07T22:00:00.000Z",
    weekly: true,
    place: "Sudikoff 006",
    href: "/calendar/meeting/m1",
    joinUrl: null,
    notesHref: null,
    ...over,
  });
  const build = (over = {}) => buildSchedule({ meetings: [], partnerCheckInAt: null, progress: null, ...over });

  it("is empty with nothing planned", () => {
    expect(build()).toEqual([]);
  });

  it("puts meetings and the next sprint in date order", () => {
    const items = build({ meetings: [meeting({ key: "late", startsAt: "2027-01-20T21:00:00.000Z" }), meeting()], progress: progress() });
    expect(items.map((i) => i.key)).toEqual(["m1", "sprint", "late"]);
  });

  it("skips the sprint that starts today, and shows none when sprints are off", () => {
    expect(build({ progress: progress() })[0]).toMatchObject({ at: "2027-01-11T00:00:00.000Z", allDay: true, weekly: true });
    expect(build({ progress: progress({ terms: [] }) })).toEqual([]);
  });

  it("doesn't call sprints weekly when they follow meetings, or before the first one", () => {
    expect(build({ progress: progress({ anchor: "Meeting" }) })[0]!.weekly).toBe(false);
    expect(build({ progress: progress({ todayMs: monday - DAY }) })[0]).toMatchObject({ at: "2027-01-04T00:00:00.000Z", weekly: false });
  });

  it("adds the partner check-in only when no partner meeting is coming up", () => {
    const partnerCheckInAt = "2027-01-05T15:00:00.000Z";
    expect(build({ partnerCheckInAt, meetings: [meeting()] }).map((i) => i.title)).toEqual(["Partner check-in", "Stand-up"]);
    expect(build({ partnerCheckInAt, meetings: [meeting({ isPartner: true })] }).map((i) => i.title)).toEqual(["Stand-up"]);
  });
});

describe("buildWhatsNew", () => {
  const now = new Date("2027-01-31T12:00:00.000Z");
  const person = (id: string) => ({ id, name: `Person ${id}`, photoUrl: null });
  const join = (id: string, at: string, termCode = "27W") => ({ ...person(id), at, termCode });
  const add = (id: string, at: string, by: ReturnType<typeof person> | null = person("a")) => ({
    id,
    title: `Doc ${id}`,
    href: `/documents/${id}`,
    what: "a document",
    by,
    at,
  });

  it("says who added what, newest first", () => {
    const news = buildWhatsNew({ added: [add("1", "2027-01-20T00:00:00.000Z"), add("2", "2027-01-25T00:00:00.000Z", null)], joins: [], now });
    expect(news.map((n) => [n.title, n.detail])).toEqual([
      ["Doc 2", "Added a document"],
      ["Doc 1", "Person a added a document"],
    ]);
  });

  it("groups people who joined on the same day", () => {
    const joins = [join("a", "2027-01-20T10:00:00.000Z"), join("b", "2027-01-20T11:00:00.000Z"), join("c", "2027-01-22T10:00:00.000Z")];
    expect(buildWhatsNew({ added: [], joins, now }).map((n) => [n.title, n.detail, n.href])).toEqual([
      ["Person c", "Joined the team", "/members/c"],
      ["2 people joined the team", "Person a, Person b", null],
    ]);
  });

  it("doesn't announce someone who was already on the team", () => {
    const joins = [join("a", "2027-01-20T10:00:00.000Z"), join("a", "2026-09-20T10:00:00.000Z", "26F")];
    expect(buildWhatsNew({ added: [], joins, now })).toEqual([]);
  });

  it("shows at most six things", () => {
    const added = Array.from({ length: 9 }, (_, i) => add(String(i), `2027-01-1${i}T00:00:00.000Z`));
    expect(buildWhatsNew({ added, joins: [], now })).toHaveLength(6);
  });
});
