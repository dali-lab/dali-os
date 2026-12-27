import {
  RECEIVER_LABELS,
  RECEIVER_SLOTS,
  type ReceiverFolderType,
  type ReceiverProcessType,
} from "~/drive/lib/drive-receivers";

import { isProjectsSpace } from "~/drive/lib/drive-spaces";
import { pickDrives, type PickerRows } from "~/components/drive/picker-rows";

export type SlotChoice = {
  processType: ReceiverProcessType;
  processId: string | null;
  folderType: ReceiverFolderType;
};

export const CHOICE_NONE = "none";

export type Choice = typeof CHOICE_NONE | `slot:${string}`;

export type ReceiverRequest =
  | { intent: "set"; processType: ReceiverProcessType; processId?: string; folderType: ReceiverFolderType; folderId: string }
  | { intent: "clear"; processType: ReceiverProcessType; processId?: string; folderType: ReceiverFolderType };

const SPACE_PROCESS: Record<string, Exclude<ReceiverProcessType, "Project">> = {
  core: "Core",
  mentorship: "Mentorship",
  lab: "Lab",
};

function slotsOf(processType: ReceiverProcessType, processId: string | null): SlotChoice[] {
  return RECEIVER_SLOTS[processType].map((folderType) => ({ processType, processId, folderType }));
}

/** The process slots a folder in this space can receive for, given who is looking. Core decides lab-wide
 *  filing; a project's members decide where its own meetings land. */
export function eligibleSlotsFor(
  scopeId: string,
  projectId: string | null,
  isCore: boolean,
  isProjectMember: boolean,
): SlotChoice[] {
  const spaceProcess = SPACE_PROCESS[scopeId];
  if (spaceProcess) return isCore ? slotsOf(spaceProcess, null) : [];
  if (projectId && (isProjectsSpace(scopeId) || scopeId.startsWith("project:"))) {
    return isCore || isProjectMember ? slotsOf("Project", projectId) : [];
  }
  return [];
}

type TreeItem = { id: string; parentFolderId: string | null; title?: string };

/** The project a folder belongs to: the embedded `project:<id>` scope names it, and in the Projects drive it is the
 *  synthetic top-level folder at the end of the parent chain. */
export function projectIdFor(scopeId: string, items: TreeItem[], folderId: string): string | null {
  if (scopeId.startsWith("project:")) return scopeId.slice("project:".length);
  if (!isProjectsSpace(scopeId)) return null;
  const byId = new Map(items.map((i) => [i.id, i]));
  const seen = new Set<string>();
  let cur = byId.get(folderId);
  while (cur && cur.parentFolderId !== null && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = byId.get(cur.parentFolderId);
  }
  return cur && cur.parentFolderId === null && cur.id !== folderId ? cur.id : null;
}

export type MeetingsOption = { slot: SlotChoice; space: string };

/** The one setting Folder settings offers: whether new meeting notebooks of this folder's space file here. Null where
 *  the space has no Meetings slot (Mentorship, Education) or the viewer can't change it. */
export function meetingsOptionFor({
  scopeId,
  scopeLabel,
  items,
  folderId,
  isCore,
  isProjectMember,
}: {
  scopeId: string;
  scopeLabel: string;
  items: TreeItem[];
  folderId: string;
  isCore: boolean;
  isProjectMember: boolean;
}): MeetingsOption | null {
  const projectId = projectIdFor(scopeId, items, folderId);
  const slot = eligibleSlotsFor(scopeId, projectId, isCore, isProjectMember).find((s) => s.folderType === "Meetings");
  if (!slot) return null;
  if (slot.processType === "Core") return { slot, space: "Core" };
  if (slot.processType === "Lab") return { slot, space: "General" };
  const projectName = scopeId.startsWith("project:") ? scopeLabel : items.find((i) => i.id === projectId)?.title;
  return { slot, space: projectName || "this project" };
}

/** A real page folder: not a Drive root, and not the synthetic project/offering rows the Projects and Education
 *  drives list as folders. */
export function isPageFolder(item: { type: string; href: string; folderType?: string | null }): boolean {
  return item.type === "folder" && item.folderType !== "Root" && item.href.startsWith("/documents/");
}

export function slotChoice(slot: SlotChoice): Choice {
  return `slot:${slot.processType}:${slot.folderType}`;
}

/** Which option reflects the folder today. A slot is the folder's own when the slot's receiver is this folder. */
export function currentChoice({
  folderId,
  slots,
  holders,
}: {
  folderId: string;
  slots: SlotChoice[];
  /** `folderType` -> id of the folder holding that slot, for the process the slots belong to. */
  holders: Partial<Record<ReceiverFolderType, string | null>>;
}): Choice {
  const held = slots.find((s) => holders[s.folderType] === folderId);
  if (held) return slotChoice(held);
  return CHOICE_NONE;
}

function slotRequest(slot: SlotChoice): { processType: ReceiverProcessType; processId?: string; folderType: ReceiverFolderType } {
  return {
    processType: slot.processType,
    ...(slot.processId ? { processId: slot.processId } : {}),
    folderType: slot.folderType,
  };
}

/** The writes that move a folder from one choice to another, in order. The old choice is cleared first. */
export function planChoiceChange(
  folderId: string,
  from: Choice,
  to: Choice,
  slots: SlotChoice[],
): ReceiverRequest[] {
  if (from === to) return [];
  const steps: ReceiverRequest[] = [];
  const fromSlot = slots.find((s) => slotChoice(s) === from);
  if (fromSlot) steps.push({ intent: "clear", ...slotRequest(fromSlot) });
  const toSlot = slots.find((s) => slotChoice(s) === to);
  if (toSlot) steps.push({ intent: "set", ...slotRequest(toSlot), folderId });
  return steps;
}

const PROCESS_DRIVE: Record<Exclude<ReceiverProcessType, "Project">, string> = {
  Core: "core",
  HiringCycle: "core",
  Mentorship: "mentorship",
  Lab: "lab",
};

/** Where a process's receiver can live, as the one drive the picker offers. A project is a folder inside the
 *  Projects drive, so its subtree stands in as a drive of its own. */
export function receiverPickerRows(
  rows: PickerRows,
  processType: ReceiverProcessType,
  processId: string | null,
  /** HiringCycle: the Hiring folder in Core, whose subtree is the only place a hiring receiver can live. */
  within: string | null = null,
): PickerRows {
  if (processType === "HiringCycle") return subtreeRows(rows, "core", within, "Hiring");
  if (processType !== "Project") return pickDrives(rows, (id) => id === PROCESS_DRIVE[processType]);
  const projectFolder = rows.folders.find((f) => f.driveId === "projects" && f.id === processId);
  return subtreeRows(rows, "projects", processId, projectFolder?.title ?? "");
}

/** One folder's subtree standing in as a drive of its own: the folder itself is the drive, its children the top level. */
function subtreeRows(rows: PickerRows, driveId: string, rootId: string | null, label: string): PickerRows {
  const top = rows.folders.find((f) => f.driveId === driveId && f.id === rootId);
  if (!top) return { drives: [], folders: [] };
  const inside = new Set<string>([top.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of rows.folders) {
      if (f.driveId === driveId && f.parentId !== null && inside.has(f.parentId) && !inside.has(f.id)) {
        inside.add(f.id);
        grew = true;
      }
    }
  }
  return {
    drives: [{ id: driveId, label }],
    folders: rows.folders
      .filter((f) => inside.has(f.id) && f.id !== top.id)
      .map((f) => (f.parentId === top.id ? { ...f, parentId: null } : f)),
  };
}

/** The picker destination for "nothing chosen": a drive's top level is not a folder, so it can't be a receiver. */
export function topLevelOf(rows: PickerRows): { driveId: string; folderId: null } | null {
  const drive = rows.drives[0];
  return drive ? { driveId: drive.id, folderId: null } : null;
}

export function spaceNoun(processType: ReceiverProcessType): string {
  switch (processType) {
    case "Core":
      return "Core";
    case "HiringCycle":
      return "Hiring";
    case "Mentorship":
      return "Mentorship";
    case "Lab":
      return "General";
    case "Project":
      return "project";
  }
}

/** What a folder receives, for the details pane; null for plain folders, roots and types this build doesn't know. */
export function receivesLabel(folderType: string | null | undefined): string | null {
  if (!folderType || !Object.prototype.hasOwnProperty.call(RECEIVER_LABELS, folderType)) return null;
  if (folderType === "Meetings") return "New meeting notebooks";
  return RECEIVER_LABELS[folderType as ReceiverFolderType];
}
