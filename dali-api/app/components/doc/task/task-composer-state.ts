import { nextSessionCaption } from "~/projects/progress/deadline";
import { boardPolicy } from "~/projects/lib/board-policy";
import { ymdToMs } from "~/projects/progress/offerings";
import type { ComposerOptions, TaskBoardKind, TaskOfferingOption, TaskProject, TaskProjectSection } from "./task-api";

export type TaskBlockConfig = {
  /** Set in a project's own doc: the board is fixed there. */
  projectId: string | null;
  /** The board the picker starts on, when the doc points at one. */
  defaultProjectId: string | null;
  /** Set in an offering's doc: the Education board's offering starts here. */
  offeringId: string | null;
  projects: TaskProject[];
};

/** Whether a doc offers "/task". Project docs need access to that project;
 *  any other doc needs at least one board to file the task on. An offering's
 *  doc starts on the Education board when the viewer can add to it. */
export function taskBlockConfig(
  projects: TaskProject[],
  docProjectId: string | null,
  docOfferingId: string | null = null,
): TaskBlockConfig | null {
  if (docProjectId) {
    return projects.some((p) => p.id === docProjectId)
      ? { projectId: docProjectId, defaultProjectId: null, offeringId: null, projects }
      : null;
  }
  if (projects.length === 0) return null;
  const education = docOfferingId ? projects.find((p) => p.kind === "EducationBoard") : undefined;
  return {
    projectId: null,
    defaultProjectId: education?.id ?? null,
    offeringId: education ? docOfferingId : null,
    projects,
  };
}

export const BOARD_SECTIONS: { key: TaskProjectSection; label: string }[] = [
  { key: "lab", label: "Lab boards" },
  { key: "yours", label: "Your projects" },
  { key: "all", label: "All projects" },
];

export type BoardSection = { key: TaskProjectSection; label: string; boards: TaskProject[] };

/** The picker's sections in order, each narrowed to the boards matching the
 *  search. Sections with nothing left are dropped. */
export function boardSections(projects: TaskProject[], query: string): BoardSection[] {
  const q = query.trim().toLowerCase();
  return BOARD_SECTIONS.map(({ key, label }) => ({
    key,
    label,
    boards: projects.filter((p) => (p.section ?? "yours") === key && (!q || p.name.toLowerCase().includes(q))),
  })).filter((section) => section.boards.length > 0);
}

export function boardKindOf(projects: TaskProject[], projectId: string | null): TaskBoardKind {
  return projects.find((p) => p.id === projectId)?.kind ?? "Standard";
}

export type ComposerFields = { sprint: boolean; parent: boolean; offering: boolean };

export function composerFields(kind: TaskBoardKind): ComposerFields {
  const { sprints, parent, offering } = boardPolicy(kind);
  return { sprint: sprints, parent, offering };
}

export function dueIsoToDay(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "";
}

export function offeringFor(options: ComposerOptions | null, offeringId: string | null): TaskOfferingOption | null {
  return offeringId ? (options?.offerings.find((o) => o.id === offeringId) ?? null) : null;
}

/** The deadline a new task gets unless the author picks another: the board's
 *  suggestion, or the chosen offering's on the Education board. */
export function defaultDueDate(options: ComposerOptions | null, offeringId: string | null): string {
  if (!options) return "";
  return dueIsoToDay(offeringFor(options, offeringId)?.defaultDueAt ?? options.defaultDueAt);
}

/** What the suggested deadline means, in one plain line. Empty once the author
 *  has picked their own date. */
export function composerHint(
  options: ComposerOptions | null,
  offeringId: string | null,
  picked: boolean,
  now: Date = new Date(),
): string {
  if (!options || picked) return "";
  if (options.kind === "EducationBoard") {
    const offering = offeringFor(options, offeringId);
    const beforeSession = offering && nextSessionCaption(offering.defaultDueAt, offering.sessions.map(ymdToMs), now.getTime());
    return beforeSession ? "Due the day before the offering's next session." : "Due date is the end of this week.";
  }
  return options.sprint ? `Due date is the end of Sprint ${options.sprint.number}.` : "Due date is the end of this week.";
}

/** Where a task lives, for the block's middle column. */
export function taskPlaceLabel(task: {
  projectName: string;
  projectKind?: string;
  sprintNumber?: number | null;
  offeringName?: string | null;
}, inOwnProjectDoc: boolean): string {
  if (task.projectKind === "EducationBoard") return task.offeringName || "Education taskboard";
  const sprint = task.sprintNumber ? `Sprint ${task.sprintNumber}` : "";
  if (task.projectKind === "CoreBoard") return ["Core taskboard", sprint].filter(Boolean).join(" · ");
  return inOwnProjectDoc ? sprint : [task.projectName, sprint].filter(Boolean).join(" · ");
}

export function composerCanSubmit(draft: { title: string; projectId: string | null }): boolean {
  return Boolean(draft.title.trim() && draft.projectId);
}
