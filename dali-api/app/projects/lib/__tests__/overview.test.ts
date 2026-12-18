import { describe, it, expect } from "vitest";
import {
  buildLinkChips,
  figmaLabel,
  formatDay,
  formatMonthDay,
  hostLabel,
  numberedLabels,
  pickOverviewTeam,
  repoLabel,
} from "../overview";

const none = { deploymentUrl: null, slackChannelName: null, slackChannelId: null, repoUrls: [], figmaUrls: [], paperUrls: [], magicPatternsUrls: [] };

describe("buildLinkChips", () => {
  it("shows nothing when no link is filled in", () => {
    expect(buildLinkChips(none)).toEqual([]);
  });

  it("labels the deployment by its host without protocol, www or path", () => {
    const [chip] = buildLinkChips({ ...none, deploymentUrl: "https://www.trails.dali.app/map?x=1" });
    expect(chip).toMatchObject({ kind: "deployment", label: "trails.dali.app", href: "https://www.trails.dali.app/map?x=1" });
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

  it("labels Paper and Magic Patterns links by tool, numbered when there are several", () => {
    const chips = buildLinkChips({
      ...none,
      paperUrls: ["https://paper.design/file/a", "https://paper.design/file/b"],
      magicPatternsUrls: ["https://www.magicpatterns.com/c/x"],
    });
    expect(chips).toEqual([
      { key: "paper:https://paper.design/file/a", kind: "paper", label: "Paper 1", href: "https://paper.design/file/a" },
      { key: "paper:https://paper.design/file/b", kind: "paper", label: "Paper 2", href: "https://paper.design/file/b" },
      {
        key: "magicPatterns:https://www.magicpatterns.com/c/x",
        kind: "magicPatterns",
        label: "Magic Patterns",
        href: "https://www.magicpatterns.com/c/x",
      },
    ]);
  });

  it("orders deployment, Slack, repositories, Figma, Paper, then Magic Patterns", () => {
    const chips = buildLinkChips({
      deploymentUrl: "https://a.dev",
      slackChannelName: "x",
      slackChannelId: null,
      repoUrls: ["https://github.com/o/r"],
      figmaUrls: ["https://figma.com/design/k/n"],
      paperUrls: ["https://paper.design/file/a"],
      magicPatternsUrls: ["https://www.magicpatterns.com/c/x"],
    });
    expect(chips.map((c) => c.kind)).toEqual(["deployment", "slack", "repo", "figma", "paper", "magicPatterns"]);
  });
});

describe("label helpers", () => {
  it("falls back to the raw text for an unparseable URL", () => {
    expect(hostLabel("not a url/")).toBe("not a url");
    expect(repoLabel("owner/repo")).toBe("repo");
    expect(figmaLabel("nonsense")).toBe("Figma");
  });

  it("numbers labels only when there is more than one link", () => {
    expect(numberedLabels("Paper", [])).toEqual([]);
    expect(numberedLabels("Paper", ["a"])).toEqual(["Paper"]);
    expect(numberedLabels("Paper", ["a", "b", "c"])).toEqual(["Paper 1", "Paper 2", "Paper 3"]);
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

describe("date formatting", () => {
  it("formats a check-in as weekday, month and day in the given zone", () => {
    expect(formatDay("2026-12-09T15:00:00Z", "UTC")).toBe("Wed, Dec 9");
    expect(formatDay("2026-12-10T02:00:00Z", "America/New_York")).toBe("Wed, Dec 9");
  });

  it("formats a decision date as month and day", () => {
    expect(formatMonthDay("2027-01-15T12:00:00Z", "UTC")).toBe("Jan 15");
  });
});
