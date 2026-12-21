import { boardPolicy } from "~/projects/lib/board-policy";
import type { BoardKind } from "./types";
import {
  GROUP_LABELS,
  LIST_COLUMN_LABELS,
  LIST_MODE_LABELS,
  groupOptions,
  listColumns,
  listModes,
  type GroupBy,
  type ListColumn,
  type ListMode,
} from "./state";
import type { ProgressView } from "./state";

export const VIEW_LABELS: Record<ProgressView, string> = { board: "Board", list: "List", timeline: "Timeline" };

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

export type DisplayToggle = "showEmptyGroups" | "showDone" | "showArchived";

export type DisplayControls = {
  groupBy: { value: GroupBy; label: string }[];
  cardFields: { key: CardFieldKey; label: string }[];
  toggles: DisplayToggle[];
  columns: { key: ListColumn; label: string }[];
  listModes: { value: ListMode; label: string }[];
};

export function displayControls(
  kind: BoardKind,
  view: ProgressView,
  list: { epicFlag: boolean; mode: ListMode } = { epicFlag: false, mode: "tasks" },
): DisplayControls | null {
  if (view === "timeline") return null;
  if (view === "board") {
    return {
      groupBy: groupOptions(kind).map((value) => ({ value, label: GROUP_LABELS[value] })),
      cardFields: cardFieldOptions(kind),
      toggles: ["showEmptyGroups", "showDone"],
      columns: [],
      listModes: [],
    };
  }
  const modes = listModes(kind, list.epicFlag);
  const modeOptions = modes.length > 1 ? modes.map((value) => ({ value, label: LIST_MODE_LABELS[value] })) : [];
  if (list.mode === "plan" && modes.includes("plan")) {
    return { groupBy: [], cardFields: [], toggles: ["showArchived"], columns: [], listModes: modeOptions };
  }
  return {
    groupBy: [],
    cardFields: [],
    toggles: ["showDone"],
    columns: listColumns(kind).map((key) => ({ key, label: LIST_COLUMN_LABELS[key] })),
    listModes: modeOptions,
  };
}

export function toggleLabel(kind: BoardKind, toggle: DisplayToggle): string {
  if (toggle === "showArchived") return "Show archived";
  return toggle === "showDone" ? boardPolicy(kind).display.showDoneLabel : "Show empty groups";
}
