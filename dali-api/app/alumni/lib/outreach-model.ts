import { DEFAULT_HIDDEN_WHEN_OFF, boardPolicy } from "~/projects/lib/board-policy";
import { buildGroups, type BoardGroup } from "~/projects/progress/board/model";
import type { TaskStatus } from "~/projects/lib/task-board";
import type { ProgressTask } from "~/projects/progress/types";
import type { RosterRow } from "./roster-rows";

export const NUDGE_AFTER_DAYS = 10;
const DAY = 86_400_000;

export type OutreachRole = {
  id: string;
  epicId: string;
  title: string;
  slots: number | null;
  done: number;
  checklist: { text: string; done: boolean }[] | null;
  archived?: boolean;
};

export type OutreachInitiative = {
  id: string;
  title: string;
  startsAt: string | null;
  endsAt: string | null;
  ownerId: string | null;
  ownerName: string | null;
  communityEventId: string | null;
  scheduledMeetingId: string | null;
  linkLabel: string | null;
  archived?: boolean;
  roles: OutreachRole[];
};

export type OutreachDecline = { alumId: string; storyId: string | null; epicId: string | null; label: string };

export type OutreachBoardExtras = {
  initiatives: OutreachInitiative[];
  declines: OutreachDecline[];
  eventOptions: { id: string; title: string; startsAt: string }[];
  meetingOptions: { id: string; title: string }[];
};

export function roleSlots(slots: number | null | undefined): number {
  return slots ?? 1;
}

export function openSlots(slots: number | null | undefined, done: number): number {
  return Math.max(0, roleSlots(slots) - done);
}

export function filledCount(slots: number | null | undefined, done: number): number {
  return Math.min(done, roleSlots(slots));
}

export function outreachTitle(alumName: string, roleTitle: string): string {
  return `${alumName} · ${roleTitle}`;
}

export function classYearLabel(year: number | null | undefined): string {
  return year ? `'${String(year).slice(-2)}` : "";
}

export function daysSince(iso: string | null | undefined, nowMs: number): number | null {
  if (!iso) return null;
  return Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / DAY));
}

export function emailChip(
  task: Pick<ProgressTask, "status" | "outreach">,
  nowMs: number,
): { days: number; stale: boolean } | null {
  const days = daysSince(task.outreach?.lastContactedAt, nowMs);
  if (days === null || task.status !== "InProgress") return null;
  return { days, stale: days > NUDGE_AFTER_DAYS };
}

export function initiativeStart(i: Pick<OutreachInitiative, "startsAt" | "endsAt">): number | null {
  const at = i.startsAt ?? i.endsAt;
  return at ? new Date(at).getTime() : null;
}

export function sortInitiatives<T extends Pick<OutreachInitiative, "startsAt" | "endsAt" | "title">>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => {
    const as = initiativeStart(a);
    const bs = initiativeStart(b);
    if (as === null && bs !== null) return 1;
    if (bs === null && as !== null) return -1;
    if (as !== null && bs !== null && as !== bs) return as - bs;
    return a.title.localeCompare(b.title);
  });
}

export function formatInitiativeDates(i: Pick<OutreachInitiative, "startsAt" | "endsAt">): string | null {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  if (i.startsAt && i.endsAt && i.startsAt.slice(0, 10) !== i.endsAt.slice(0, 10)) return `${fmt(i.startsAt)} to ${fmt(i.endsAt)}`;
  const one = i.startsAt ?? i.endsAt;
  return one ? fmt(one) : null;
}

export function liveInitiatives<T extends Pick<OutreachInitiative, "archived" | "roles">>(list: readonly T[]): T[] {
  return list.filter((i) => !i.archived).map((i) => ({ ...i, roles: i.roles.filter((r) => !r.archived) }));
}

export type OpenRole = { role: OutreachRole; initiative: OutreachInitiative; open: number };

export function openRoles(
  initiatives: readonly OutreachInitiative[],
  scope: { initiativeId?: string | null } = {},
): OpenRole[] {
  return sortInitiatives(liveInitiatives(initiatives))
    .filter((i) => !scope.initiativeId || i.id === scope.initiativeId)
    .flatMap((initiative) =>
      initiative.roles
        .map((role) => ({ role, initiative, open: openSlots(role.slots, role.done) }))
        .filter((r) => r.open > 0),
    );
}

export function openRoleLabel(r: OpenRole): string {
  return `${r.role.title} · ${r.open} open`;
}

export type OutreachGroupKind = "status" | "initiative" | "owner";

export type OutreachGroup = Omit<BoardGroup, "kind"> & {
  kind: OutreachGroupKind;
  initiative: OutreachInitiative | null;
  openRoles: OpenRole[];
};

export const INITIATIVE_KEY = "initiative:";

export function initiativeGroupKey(id: string): string {
  return `${INITIATIVE_KEY}${id}`;
}

export function buildOutreachGroups(input: {
  tasks: readonly ProgressTask[];
  kind: OutreachGroupKind;
  showDeclined: boolean;
  showEmpty: boolean;
  initiatives: readonly OutreachInitiative[];
  members: readonly { id: string; name: string }[];
  initiativeId?: string | null;
}): OutreachGroup[] {
  const { tasks, kind, showDeclined, showEmpty, initiatives, members, initiativeId } = input;
  const policy = boardPolicy("AlumniOutreach");
  const roles = openRoles(initiatives, { initiativeId });

  if (kind === "initiative") {
    const visible = showDeclined ? [...tasks] : tasks.filter((t) => t.status !== "Cancelled");
    const rank = (t: ProgressTask) => (t.status === "Cancelled" ? 1 : 0);
    return sortInitiatives(initiatives.filter((i) => !i.archived || tasks.some((t) => t.epicId === i.id)))
      .map((initiative) => {
        const cards = visible
          .filter((t) => t.epicId === initiative.id)
          .sort((a, b) => rank(a) - rank(b) || a.position - b.position);
        const own = roles.filter((r) => r.initiative.id === initiative.id);
        return {
          key: initiativeGroupKey(initiative.id),
          kind,
          label: initiative.title,
          status: null,
          value: initiative.id,
          ...(initiative.archived ? { archived: true } : {}),
          cards,
          initiative,
          openRoles: own,
        };
      })
      .filter((g) => !initiativeId || g.value === initiativeId);
  }

  const base = buildGroups({
    tasks,
    kind,
    showEmpty,
    showDone: showDeclined,
    hiddenWhenOff: policy.display.hiddenWhenOff,
    stories: [],
    members,
  });
  const unowned = kind === "owner" ? roles : [];
  return base
    .filter((g) => !(kind === "owner" && g.value === null && g.cards.length === 0 && unowned.length === 0 && base.length > 1))
    .map((g) => ({
      ...g,
      kind,
      label: g.status ? policy.statusLabels[g.status] : kind === "owner" && g.value === null ? "No owner" : g.label,
      initiative: null,
      openRoles: kind === "status" && g.status === "Todo" ? roles : kind === "owner" && g.value === null ? unowned : [],
    }));
}

export type OutreachDropPlan =
  | { type: "status"; status: TaskStatus }
  | { type: "owner"; assigneeIds: string[] };

export function planOutreachDrop(input: {
  kind: OutreachGroupKind;
  task: Pick<ProgressTask, "status" | "assignees">;
  fromKey: string;
  toKey: string;
}): OutreachDropPlan | null {
  const { kind, task, fromKey, toKey } = input;
  if (kind === "initiative" || fromKey === toKey) return null;
  if (kind === "status") return { type: "status", status: toKey as TaskStatus };
  const targetId = toKey.slice("owner:".length);
  const sourceId = fromKey.startsWith("owner:") ? fromKey.slice("owner:".length) : null;
  const current = task.assignees.map((a) => a.id);
  const next = current.filter((id) => id !== sourceId && id !== "none");
  if (targetId !== "none" && !next.includes(targetId)) next.push(targetId);
  const same = next.length === current.length && next.every((id) => current.includes(id));
  return same ? null : { type: "owner", assigneeIds: next };
}

export function hiddenWhenOffFor(): readonly TaskStatus[] {
  return boardPolicy("AlumniOutreach").display.hiddenWhenOff ?? DEFAULT_HIDDEN_WHEN_OFF;
}

export function alumLookup(rows: readonly RosterRow[]): Map<string, RosterRow> {
  return new Map(rows.map((r) => [r.id, r]));
}

export function alumNameOf(task: Pick<ProgressTask, "title" | "outreach">, lookup: Map<string, RosterRow>): string {
  const row = task.outreach?.alumId ? lookup.get(task.outreach.alumId) : null;
  return row?.name ?? task.title.split(" · ")[0] ?? task.title;
}

export type DeclineNote = { label: string };

export function declineWarning(
  declines: readonly OutreachDecline[],
  alumId: string,
  target: { storyId: string | null; epicId: string | null },
): string | null {
  const hit = declines.find(
    (d) =>
      d.alumId === alumId &&
      ((target.storyId && d.storyId === target.storyId) || (target.epicId && d.epicId === target.epicId)),
  );
  return hit ? `Declined ${hit.label}` : null;
}

export function pickerOptions(
  rows: readonly RosterRow[],
  declines: readonly OutreachDecline[],
  target: { storyId: string | null; epicId: string | null },
  takenAlumIds: ReadonlySet<string> = new Set(),
) {
  return rows
    .filter((r) => !takenAlumIds.has(r.id))
    .map((r) => ({
      value: r.id,
      label: r.name,
      detail: [classYearLabel(r.classYear), r.city].filter(Boolean).join(" · "),
      warning: declineWarning(declines, r.id, target),
    }));
}

export type OutreachListSortKey = "alum" | "initiative" | "role" | "lastEmail";

export function lastEmailSortValue(t: Pick<ProgressTask, "outreach">): number | null {
  const at = t.outreach?.lastContactedAt;
  return at ? new Date(at).getTime() : null;
}

export type StatusHistoryEntry = { from: TaskStatus; to: TaskStatus; at: string };
export type OtherInitiativeEntry = {
  id: string;
  initiative: string | null;
  role: string | null;
  status: TaskStatus;
  archived: boolean;
};
export type AlumHistory = { statusChanges: StatusHistoryEntry[]; others: OtherInitiativeEntry[] };

export function noMatchTitle(query: string): string {
  return query ? `No alumni match “${query}”` : "No alumni match these filters";
}
