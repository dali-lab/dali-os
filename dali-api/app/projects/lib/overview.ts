import type { ProjectMeeting } from "~/calendar/lib/upcoming-meetings.server";
import { DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";
import { flattenSprints } from "~/projects/progress/sprints";
import type { ProgressBoardData } from "~/projects/progress/types";

export type LinkChipKind = "deployment" | "slack" | "repo" | "figma" | "added";

/** Past this many, repositories fold into one row. */
export const REPOS_SHOWN = 2;

export type LinkChip = { key: string; kind: LinkChipKind; label: string; meta: string; href: string | null; linkId?: string };

export type SavedLink = { id: string; url: string; label: string; renames: boolean };

type LinkSource = {
  deploymentUrl: string | null;
  slackChannelName: string | null;
  slackChannelId: string | null;
  repoUrls: string[];
  figmaUrls: string[];
  links: SavedLink[];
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

export function buildLinkChips(project: LinkSource): LinkChip[] {
  const chips: LinkChip[] = [];
  const nameFor = (url: string, usual: string) => project.links.find((l) => l.renames && l.url === url)?.label ?? usual;
  if (project.deploymentUrl) {
    chips.push({
      key: "deployment",
      kind: "deployment",
      label: nameFor(project.deploymentUrl, "Live site"),
      meta: hostLabel(project.deploymentUrl),
      href: project.deploymentUrl,
    });
  }
  if (project.slackChannelName) {
    chips.push({
      key: "slack",
      kind: "slack",
      label: `#${project.slackChannelName}`,
      meta: "Slack",
      href: project.slackChannelId
        ? `https://slack.com/app_redirect?channel=${project.slackChannelId}`
        : null,
    });
  }
  for (const url of project.figmaUrls) {
    chips.push({ key: `figma:${url}`, kind: "figma", label: nameFor(url, figmaLabel(url)), meta: "Figma", href: url });
  }
  for (const link of project.links) {
    if (link.renames) continue;
    chips.push({ key: link.id, kind: "added", label: link.label, meta: hostLabel(link.url), href: link.url, linkId: link.id });
  }
  for (const url of project.repoUrls) {
    chips.push({ key: `repo:${url}`, kind: "repo", label: nameFor(url, repoLabel(url)), meta: "GitHub", href: url });
  }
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


/** One entry per person, with every role they have on the team. */
export function membersByPerson<T extends { userId: string; domain: string; level: string }>(
  members: readonly T[],
): (T & { roles: string; isMentor: boolean })[] {
  const byUser = new Map<string, T[]>();
  for (const m of members) byUser.set(m.userId, [...(byUser.get(m.userId) ?? []), m]);
  return [...byUser.values()].map((rows) => ({
    ...rows[0]!,
    roles: [...new Set(rows.map((r) => r.domain))].join(", "),
    isMentor: rows.some((r) => r.level === "P3"),
  }));
}

/** "2 of 3": how far through its terms a project is. */
export function termProgress(
  planned: readonly { sortKey: number }[],
  termCount: number,
  current: { sortKey: number } | null,
): string {
  const total = Math.max(termCount, planned.length);
  const reached = current ? planned.filter((t) => t.sortKey <= current.sortKey).length : 0;
  if (reached > 0) return `${reached} of ${total}`;
  return `${total} ${total === 1 ? "term" : "terms"}, not started`;
}

export type ScheduleItem = {
  key: string;
  title: string;
  at: string;
  /** Sprint days are calendar days, the same for everyone; meetings are in the reader's time. */
  allDay: boolean;
  weekly: boolean;
  note: string | null;
  href: string | null;
  joinUrl: string | null;
  notesHref: string | null;
};

export function buildSchedule({
  meetings,
  partnerCheckInAt,
  progress,
}: {
  meetings: readonly ProjectMeeting[];
  partnerCheckInAt: string | null;
  progress: Pick<ProgressBoardData, "terms" | "anchor" | "todayMs"> | null;
}): ScheduleItem[] {
  const items: ScheduleItem[] = meetings.map((m) => ({
    key: m.key,
    title: m.title,
    at: m.startsAt,
    allDay: false,
    weekly: m.weekly,
    note: m.place,
    href: m.href,
    joinUrl: m.joinUrl,
    notesHref: m.notesHref,
  }));
  const plain = { note: null, href: null, joinUrl: null, notesHref: null };
  if (partnerCheckInAt && !meetings.some((m) => m.isPartner)) {
    items.push({ ...plain, key: "partner-check-in", title: "Partner check-in", at: partnerCheckInAt, allDay: false, weekly: false });
  }
  const sprint = progress && flattenSprints(progress.terms).find((s) => s.startsOn > utcDayMs(progress.todayMs));
  if (sprint) {
    items.push({
      ...plain,
      key: "sprint",
      title: "Next sprint starts",
      at: new Date(sprint.startsOn).toISOString(),
      allDay: true,
      weekly: progress.anchor !== "Meeting" && sprint.number > 1,
    });
  }
  return items.sort((a, b) => a.at.localeCompare(b.at));
}

export const NEWS_DAYS = 30;
export const NEWS_SHOWN = 6;

type NewsPerson = { id: string; name: string; photoUrl: string | null };

export type NewsAdd = { id: string; title: string; href: string; what: string; by: NewsPerson | null; at: string };

export type JoinRow = NewsPerson & { termCode: string; at: string };

export type NewsItem = {
  key: string;
  title: string;
  detail: string;
  at: string;
  href: string | null;
  /** Null when a row is about several people. */
  person: NewsPerson | null;
};

export function buildWhatsNew({
  added,
  joins,
  now,
}: {
  added: readonly NewsAdd[];
  joins: readonly JoinRow[];
  now: Date;
}): NewsItem[] {
  const since = new Date(now.getTime() - NEWS_DAYS * DAY_MS).toISOString();
  const news: NewsItem[] = added.map((a) => ({
    key: a.id,
    title: a.title,
    detail: a.by ? `${a.by.name} added ${a.what}` : `Added ${a.what}`,
    at: a.at,
    href: a.href,
    person: a.by,
  }));

  const firstJoin = new Map<string, JoinRow>();
  for (const j of [...joins].sort((a, b) => a.at.localeCompare(b.at))) {
    if (!firstJoin.has(j.id)) firstJoin.set(j.id, j);
  }
  const byDay = new Map<string, JoinRow[]>();
  for (const j of firstJoin.values()) {
    if (j.at < since) continue;
    const day = `${j.termCode}:${j.at.slice(0, 10)}`;
    byDay.set(day, [...(byDay.get(day) ?? []), j]);
  }
  for (const [day, people] of byDay) {
    const last = people.at(-1)!;
    const alone = people.length === 1;
    news.push({
      key: `join:${day}`,
      title: alone ? last.name : `${people.length} people joined the team`,
      detail: alone ? "Joined the team" : people.map((p) => p.name).join(", "),
      at: last.at,
      href: alone ? `/members/${last.id}` : null,
      person: alone ? { id: last.id, name: last.name, photoUrl: last.photoUrl } : null,
    });
  }
  return news.sort((a, b) => b.at.localeCompare(a.at)).slice(0, NEWS_SHOWN);
}
