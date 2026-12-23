import { boardPolicy } from "~/projects/lib/board-policy";
import type { BoardKind } from "./types";
import {
  GROUP_LABELS,
  LIST_COLUMN_LABELS,
  PLAN_COLUMNS,
  PLAN_COLUMN_LABELS,
  availableSides,
  groupOptions,
  layoutsFor,
  listColumns,
  sideOf,
  type GroupBy,
  type ListColumn,
  type PlanColumn,
  type ProgressSide,
} from "./state";
import type { ProgressView } from "./state";

export const VIEW_LABELS: Record<ProgressView, string> = { board: "Board", list: "List", timeline: "Timeline", outline: "Outline" };

export type CardFieldKey = "parent" | "owner" | "deadline" | "carry" | "status" | "email";

export function cardFieldOptions(kind: BoardKind): { key: CardFieldKey; label: string }[] {
  if (kind === "AlumniOutreach") {
    return [
      { key: "status", label: "Status" },
      { key: "parent", label: "Role" },
      { key: "owner", label: "Owner" },
      { key: "email", label: "Days since email" },
    ];
  }
  const parent = kind === "EducationBoard" ? "Offering" : kind === "CoreBoard" ? null : "Story";
  const fields: { key: CardFieldKey; label: string }[] = [];
  if (parent) fields.push({ key: "parent", label: parent });
  fields.push({ key: "owner", label: "Owner" }, { key: "deadline", label: "Deadline" });
  if (kind !== "EducationBoard") fields.push({ key: "carry", label: "Carried over" });
  return fields;
}

export type DisplayToggle = "showEmptyGroups" | "showDone" | "showArchived" | "expandStories" | "showMilestones";

export type DisplayControls = {
  groupBy: { value: GroupBy; label: string }[];
  cardFields: { key: CardFieldKey; label: string }[];
  toggles: DisplayToggle[];
  columns: { key: ListColumn; label: string }[];
  planColumns: { key: PlanColumn; label: string }[];
};

export function displayControls(kind: BoardKind, view: ProgressView, opts: { unified?: boolean } = {}): DisplayControls | null {
  const none = { groupBy: [], cardFields: [], columns: [], planColumns: [] };
  if (view === "timeline") {
    if (!opts.unified || kind === "EducationBoard") return null;
    return { ...none, toggles: ["expandStories", "showMilestones"] };
  }
  if (view === "outline") {
    return {
      ...none,
      toggles: ["showArchived"],
      planColumns: PLAN_COLUMNS.map((key) => ({ key, label: PLAN_COLUMN_LABELS[key] })),
    };
  }
  if (view === "board") {
    return {
      ...none,
      groupBy: groupOptions(kind).map((value) => ({ value, label: GROUP_LABELS[value] })),
      cardFields: cardFieldOptions(kind),
      toggles: ["showEmptyGroups", "showDone"],
    };
  }
  return {
    ...none,
    toggles: ["showDone"],
    columns: listColumns(kind).map((key) => ({ key, label: LIST_COLUMN_LABELS[key] })),
  };
}

export type ToolbarControl = "side" | "layout" | "period" | "filter" | "display" | "new";

export function toolbarControls(kind: BoardKind, view: ProgressView): ToolbarControl[] {
  const controls: ToolbarControl[] = [];
  if (availableSides(kind, true).length > 1) controls.push("side");
  if (layoutsFor(sideOf(view), kind, true).length > 1) controls.push("layout");
  controls.push("period", "filter");
  if (displayControls(kind, view, { unified: true })) controls.push("display");
  controls.push("new");
  return controls;
}

export type NewMenuItem = "task" | "story" | "epic";

export function newMenuOrder(side: ProgressSide): NewMenuItem[] {
  return side === "plan" ? ["epic", "story", "task"] : ["task", "story", "epic"];
}

export function toggleLabel(kind: BoardKind, toggle: DisplayToggle): string {
  if (toggle === "showArchived") return "Show archived";
  if (toggle === "expandStories") return "Show stories expanded";
  if (toggle === "showMilestones") return "Show milestones";
  return toggle === "showDone" ? boardPolicy(kind).display.showDoneLabel : "Show empty groups";
}
