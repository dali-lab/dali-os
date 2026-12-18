export type LinkChipKind = "deployment" | "slack" | "repo" | "figma" | "paper" | "magicPatterns";

export type LinkChip = { key: string; kind: LinkChipKind; label: string; href: string | null };

type LinkSource = {
  deploymentUrl: string | null;
  slackChannelName: string | null;
  slackChannelId: string | null;
  repoUrls: string[];
  figmaUrls: string[];
  paperUrls: string[];
  magicPatternsUrls: string[];
};

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

export function hostLabel(url: string): string {
  const parsed = parse(url);
  if (!parsed) return url.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return parsed.host.replace(/^www\./, "");
}

export function repoLabel(url: string): string {
  const segment = (parse(url)?.pathname ?? url).replace(/\/+$/, "").split("/").pop() ?? "";
  return segment.replace(/\.git$/, "") || hostLabel(url);
}

export function figmaLabel(url: string): string {
  const slug = parse(url)?.pathname.split("/").filter(Boolean)[2];
  if (!slug) return "Figma";
  try {
    return decodeURIComponent(slug).replace(/-/g, " ");
  } catch {
    return slug.replace(/-/g, " ");
  }
}

export function numberedLabels(name: string, urls: string[]): string[] {
  return urls.length === 1 ? [name] : urls.map((_, i) => `${name} ${i + 1}`);
}

export function buildLinkChips(project: LinkSource): LinkChip[] {
  const chips: LinkChip[] = [];
  if (project.deploymentUrl) {
    chips.push({
      key: "deployment",
      kind: "deployment",
      label: hostLabel(project.deploymentUrl),
      href: project.deploymentUrl,
    });
  }
  if (project.slackChannelName) {
    chips.push({
      key: "slack",
      kind: "slack",
      label: `#${project.slackChannelName}`,
      href: project.slackChannelId
        ? `https://slack.com/app_redirect?channel=${project.slackChannelId}`
        : null,
    });
  }
  for (const url of project.repoUrls) {
    chips.push({ key: `repo:${url}`, kind: "repo", label: repoLabel(url), href: url });
  }
  for (const url of project.figmaUrls) {
    chips.push({ key: `figma:${url}`, kind: "figma", label: figmaLabel(url), href: url });
  }
  const paperLabels = numberedLabels("Paper", project.paperUrls);
  project.paperUrls.forEach((url, i) => {
    chips.push({ key: `paper:${url}`, kind: "paper", label: paperLabels[i], href: url });
  });
  const magicPatternsLabels = numberedLabels("Magic Patterns", project.magicPatternsUrls);
  project.magicPatternsUrls.forEach((url, i) => {
    chips.push({ key: `magicPatterns:${url}`, kind: "magicPatterns", label: magicPatternsLabels[i], href: url });
  });
  return chips;
}

type TeamLike = { code: string; sortKey: number };

export type OverviewTeamPick<T extends TeamLike> = {
  team: T | null;
  note: string | null;
  past: T[];
};

export function pickOverviewTeam<T extends TeamLike>(
  teams: T[],
  currentTerm: { code: string; sortKey: number } | null,
): OverviewTeamPick<T> {
  if (teams.length === 0) return { team: null, note: null, past: [] };
  const sorted = [...teams].sort((a, b) => b.sortKey - a.sortKey);
  const exact = currentTerm ? sorted.find((t) => t.code === currentTerm.code) : undefined;
  const latestBefore = currentTerm ? sorted.find((t) => t.sortKey <= currentTerm.sortKey) : undefined;
  const team = exact ?? latestBefore ?? sorted[0];
  const note =
    currentTerm && team.code !== currentTerm.code
      ? `Showing ${team.code}. Nobody is staffed for ${currentTerm.code} yet.`
      : null;
  return { team, note, past: sorted.filter((t) => t !== team) };
}

export function formatDay(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone,
  }).format(new Date(iso));
}

export function formatMonthDay(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone }).format(
    new Date(iso),
  );
}
