import { seedTaskLinks, type OfferingOption, type TaskBoardOptions, type TaskStatus } from "~/projects/lib/task-board";
import { boardPolicy } from "~/projects/lib/board-policy";
import { buildDeadlineContext } from "../DeadlinePicker";
import { deadlineSuggestions, deadlineValueFor, type DeadlineValue } from "../deadline";
import type { NewTaskSeed } from "../new-task";
import type { ProgressBoardData } from "../types";

export type NewTaskForm = {
  title: string;
  description: string;
  status: TaskStatus;
  sprintStartsOn: number | null;
  assigneeIds: string[];
  storyId: string;
  epicId: string;
  deadline: DeadlineValue;
  startsAt: string | null;
  dependsOn: string[];
  domainId: string;
  githubRepo: string;
  offeringId: string | null;
};

export type SeedContext = {
  data: ProgressBoardData;
  options: Pick<TaskBoardOptions, "stories"> & Partial<Pick<TaskBoardOptions, "offerings">>;
  currentUserId: string;
  selectedSprintStart: number | null;
  panelStoryId: string | null;
};

export function offeringById(
  options: Partial<Pick<TaskBoardOptions, "offerings">>,
  id: string | null,
): OfferingOption | null {
  return id ? ((options.offerings ?? []).find((o) => o.id === id) ?? null) : null;
}

export function defaultDeadline(
  data: ProgressBoardData,
  status: TaskStatus,
  sprintStartsOn: number | null,
  offering?: Pick<OfferingOption, "sessions"> | null,
): DeadlineValue {
  if (status === "Backlog") return { dueAt: null, dueAtDefault: false };
  const ctx = buildDeadlineContext(data, sprintStartsOn, offering);
  if (ctx.sprint && ctx.anchor !== "None") return deadlineValueFor(ctx.sprint.dueDefault, ctx);
  const first = deadlineSuggestions(ctx)[0];
  return first ? deadlineValueFor(first.dateMs, ctx) : { dueAt: null, dueAtDefault: false };
}

export function initialForm(seed: NewTaskSeed, ctx: SeedContext): NewTaskForm {
  const hasStories = boardPolicy(ctx.data.boardKind).parent;
  const status = seed.status ?? "Todo";
  const sprintStartsOn =
    status === "Backlog" ? null : seed.sprintStartsOn !== undefined ? seed.sprintStartsOn : ctx.selectedSprintStart;
  const links = hasStories
    ? seedTaskLinks(ctx.options.stories, {
        epicId: seed.epicId,
        storyId: seed.storyId !== undefined ? seed.storyId : ctx.panelStoryId,
      })
    : { epicId: "", storyId: "" };
  const owner = seed.ownerId === undefined ? ctx.currentUserId : seed.ownerId;
  return {
    title: "",
    description: "",
    status,
    sprintStartsOn,
    assigneeIds: owner ? [owner] : [],
    storyId: links.storyId,
    epicId: links.epicId,
    deadline: defaultDeadline(ctx.data, status, sprintStartsOn, offeringById(ctx.options, seed.offeringId ?? null)),
    startsAt: null,
    dependsOn: [],
    domainId: "",
    githubRepo: "",
    offeringId: seed.offeringId ?? null,
  };
}

export function withStatus(form: NewTaskForm, status: TaskStatus, ctx: SeedContext): NewTaskForm {
  if (status === form.status) return form;
  if (status === "Backlog") return { ...form, status, sprintStartsOn: null, deadline: { dueAt: null, dueAtDefault: false } };
  const sprintStartsOn = form.status === "Backlog" ? ctx.selectedSprintStart : form.sprintStartsOn;
  const keepsDeadline = form.status !== "Backlog" && !form.deadline.dueAtDefault && form.deadline.dueAt !== null;
  return {
    ...form,
    status,
    sprintStartsOn,
    deadline: keepsDeadline
      ? form.deadline
      : defaultDeadline(ctx.data, status, sprintStartsOn, offeringById(ctx.options, form.offeringId)),
  };
}

export function withOffering(form: NewTaskForm, offeringId: string | null, ctx: SeedContext): NewTaskForm {
  const followsDefault = form.status !== "Backlog" && (form.deadline.dueAtDefault || form.deadline.dueAt === null);
  return {
    ...form,
    offeringId,
    deadline: followsDefault
      ? defaultDeadline(ctx.data, form.status, form.sprintStartsOn, offeringById(ctx.options, offeringId))
      : form.deadline,
  };
}

export function withSprint(form: NewTaskForm, sprintStartsOn: number | null, data: ProgressBoardData): NewTaskForm {
  const followsSprint = form.deadline.dueAtDefault || form.deadline.dueAt === null;
  return {
    ...form,
    sprintStartsOn,
    deadline: followsSprint ? defaultDeadline(data, form.status, sprintStartsOn) : form.deadline,
  };
}

export function withParent(
  form: NewTaskForm,
  parent: { storyId: string; epicId: string },
): NewTaskForm {
  return { ...form, storyId: parent.storyId, epicId: parent.epicId };
}

export function createBody(form: NewTaskForm): Record<string, unknown> {
  const description = form.description.trim();
  return {
    title: form.title.trim(),
    status: form.status,
    ...(description ? { description } : {}),
    ...(form.epicId ? { epicId: form.epicId } : {}),
    ...(form.storyId ? { storyId: form.storyId } : {}),
    ...(form.startsAt ? { startsAt: form.startsAt } : {}),
    ...(form.deadline.dueAt && !form.deadline.dueAtDefault ? { dueAt: form.deadline.dueAt } : {}),
    sprintStartsOn: form.sprintStartsOn === null ? null : new Date(form.sprintStartsOn).toISOString(),
    ...(form.githubRepo ? { github: { repo: form.githubRepo } } : {}),
    ...(form.offeringId ? { offeringId: form.offeringId } : {}),
    ...(form.assigneeIds.length > 0 ? { assigneeIds: form.assigneeIds } : {}),
  };
}

export function followUpPatch(form: NewTaskForm, opts: { hasDomain: boolean }): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  if (opts.hasDomain && form.domainId) patch.domainId = form.domainId;
  if (form.dependsOn.length > 0) patch.dependsOn = form.dependsOn;
  return Object.keys(patch).length > 0 ? patch : null;
}

export function keepChips(form: NewTaskForm): NewTaskForm {
  return { ...form, title: "", description: "", dependsOn: [], githubRepo: "" };
}

export function canSubmit(form: NewTaskForm): boolean {
  return form.title.trim().length > 0;
}

export function isDirty(form: NewTaskForm): boolean {
  return form.title.trim().length > 0 || form.description.trim().length > 0;
}

export function autoDomain(
  assigneeIds: readonly string[],
  members: readonly { id: string; domainId: string | null }[],
): string {
  for (const id of assigneeIds) {
    const domainId = members.find((m) => m.id === id)?.domainId;
    if (domainId) return domainId;
  }
  return "";
}

export function ownerLabel(
  assigneeIds: readonly string[],
  members: readonly { id: string; name: string }[],
  currentUserId: string,
): string {
  if (assigneeIds.length === 0) return "Unassigned";
  const name = (id: string) => {
    const full = members.find((m) => m.id === id)?.name ?? "Someone";
    const first = full.split(" ")[0] ?? full;
    return id === currentUserId ? `${first} (you)` : first;
  };
  const first = name(assigneeIds[0]!);
  return assigneeIds.length > 1 ? `${first} +${assigneeIds.length - 1}` : first;
}
