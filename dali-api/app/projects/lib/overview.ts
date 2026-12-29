import type { ProjectMeeting } from "~/calendar/lib/upcoming-meetings.server";
import { DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";
import { TASK_STATUS_LABELS, isTaskFinished, type TaskCardModel, type TaskStatus } from "~/projects/lib/task-board";
import { flattenSprints } from "~/projects/progress/sprints";
import { boardSideHref, isOverdue } from "~/projects/progress/state";
import type { ProgressBoardData } from "~/projects/progress/types";

export type LinkChipKind = "deployment" | "slack" | "repo" | "figma";

export type LinkChip = { key: string; kind: LinkChipKind; label: string; href: string | null };

type LinkSource = {
  deploymentUrl: string | null;
  slackChannelName: string | null;
  slackChannelId: string | null;
  repoUrls: string[];
  figmaUrls: string[];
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


const PULSE_ORDER: readonly TaskStatus[] = ["Done", "InReview", "InProgress", "Todo", "Backlog"];
export const MY_TASKS_SHOWN = 4;

export type PulseTask = { id: string; title: string; status: TaskStatus; dueAt: string | null; overdue: boolean };

export type SprintPulse = {
  /** Null when no sprint is running or nothing is planned in it, so the counts cover every task. */
  sprint: { number: number; daysLeft: number } | null;
  done: number;
  total: number;
  counts: { value: TaskStatus; label: string; count: number }[];
  overdue: number;
  mine: PulseTask[];
  mineTotal: number;
};

export function buildSprintPulse(
  tasks: readonly TaskCardModel[],
  progress: Pick<ProgressBoardData, "terms" | "currentSprintStart" | "taskFields" | "todayMs">,
  userId: string,
): SprintPulse {
  const { currentSprintStart: start, taskFields, todayMs } = progress;
  const planned = tasks.filter((t) => t.status !== "Cancelled");
  const inSprint = start === null ? [] : planned.filter((t) => taskFields[t.id]?.sprintStartsOn === start);
  const running = inSprint.length > 0 ? flattenSprints(progress.terms).find((s) => s.startsOn === start) : undefined;
  const counted = running ? inSprint : planned;

  const mine = tasks
    .filter((t) => !isTaskFinished(t) && t.assignees.some((a) => a.id === userId))
    .map((t) => ({ id: t.id, title: t.title, status: t.status, dueAt: t.dueAt, overdue: isOverdue(t, todayMs) }))
    .sort((a, b) => (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999") || a.title.localeCompare(b.title));

  return {
    sprint: running
      ? { number: running.number, daysLeft: Math.max(0, Math.round((utcDayMs(running.endsOn) - utcDayMs(todayMs)) / DAY_MS)) }
      : null,
    done: counted.filter((t) => t.status === "Done").length,
    total: counted.length,
    counts: PULSE_ORDER.map((value) => ({
      value,
      label: TASK_STATUS_LABELS[value],
      count: counted.filter((t) => t.status === value).length,
    })).filter((c) => c.count > 0),
    overdue: planned.filter((t) => isOverdue(t, todayMs)).length,
    mine: mine.slice(0, MY_TASKS_SHOWN),
    mineTotal: mine.length,
  };
}

export type ComingUpItem = {
  key: string;
  kind: "meeting" | "epic";
  title: string;
  at: string;
  endsAt: string | null;
  to: string;
};

export const COMING_UP_SHOWN = 5;

export function buildComingUp({
  projectId,
  meetings,
  epics,
  epicStatus,
  todayMs,
}: {
  projectId: string;
  meetings: readonly ProjectMeeting[];
  epics: readonly { id: string; title: string; endsAt?: string | null; archived?: boolean }[];
  epicStatus: ProgressBoardData["rollups"]["epics"];
  todayMs: number;
}): ComingUpItem[] {
  const items: ComingUpItem[] = meetings.map((m) => ({
    key: `meeting:${m.id}`,
    kind: "meeting",
    title: m.title,
    at: m.startsAt,
    endsAt: m.endsAt,
    to: `/calendar/meeting/${m.id}${m.occurrence ? `?occurrence=${encodeURIComponent(m.occurrence)}` : ""}`,
  }));
  for (const e of epics) {
    if (e.archived || !e.endsAt || utcDayMs(new Date(e.endsAt).getTime()) < utcDayMs(todayMs)) continue;
    const status = epicStatus[e.id]?.effective;
    if (status && isTaskFinished({ status })) continue;
    items.push({
      key: `epic:${e.id}`,
      kind: "epic",
      title: e.title,
      at: e.endsAt,
      endsAt: null,
      to: boardSideHref(projectId, "Standard", { type: "epic", id: e.id }),
    });
  }
  return items.sort((a, b) => a.at.localeCompare(b.at)).slice(0, COMING_UP_SHOWN);
}
