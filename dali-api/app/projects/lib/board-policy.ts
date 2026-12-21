import { statusLabelsFor } from "~/lib/task-status-labels";
import type { TaskStatus } from "./task-board";

export type PolicyKind = "Standard" | "CoreBoard" | "EducationBoard" | "AlumniOutreach";
export type PolicyView = "board" | "list" | "timeline" | "outline";
export type PolicyGroup = "status" | "story" | "owner" | "offering" | "initiative";
export type PolicyListColumn =
  | "story"
  | "epic"
  | "offering"
  | "status"
  | "sprint"
  | "deadline"
  | "owner"
  | "moved"
  | "blockedBy"
  | "alum"
  | "initiative"
  | "role"
  | "lastEmail";

export type BoardPolicy = {
  kind: PolicyKind;
  statusLabels: Record<TaskStatus, string>;
  rejectedStatuses: readonly TaskStatus[];
  createStatus: TaskStatus | null;
  deadlineRequired: boolean;
  autoAssignOnProgress: boolean;
  sprints: boolean;
  autoArchive: "after-terminal" | "after-initiative-end";
  allowToBacklog: boolean;
  requiresAlum: boolean;
  views: readonly PolicyView[];
  milestoneBanner: boolean;
  githubMirror: boolean;
  domain: boolean;
  epicManagement: boolean;
  display: {
    groupBy: readonly PolicyGroup[];
    listColumns: readonly PolicyListColumn[];
    hiddenWhenOff: readonly TaskStatus[];
    showDoneLabel: string;
  };
};

export const DEFAULT_HIDDEN_WHEN_OFF: readonly TaskStatus[] = ["Done", "Cancelled"];

const STANDARD: Omit<BoardPolicy, "kind" | "statusLabels"> = {
  rejectedStatuses: [],
  createStatus: null,
  deadlineRequired: true,
  autoAssignOnProgress: false,
  sprints: true,
  autoArchive: "after-terminal",
  allowToBacklog: true,
  requiresAlum: false,
  views: ["board", "list", "timeline", "outline"],
  milestoneBanner: true,
  githubMirror: true,
  domain: true,
  epicManagement: true,
  display: {
    groupBy: ["status", "story", "owner"],
    listColumns: ["story", "epic", "status", "sprint", "deadline", "owner", "moved", "blockedBy"],
    hiddenWhenOff: DEFAULT_HIDDEN_WHEN_OFF,
    showDoneLabel: "Show done",
  },
};

const OVERRIDES: Record<PolicyKind, Partial<Omit<BoardPolicy, "kind" | "statusLabels">>> = {
  Standard: {},
  CoreBoard: {
    epicManagement: false,
    views: ["board", "list"],
    milestoneBanner: false,
    domain: false,
    display: {
      ...STANDARD.display,
      groupBy: ["status", "owner"],
      listColumns: ["status", "sprint", "deadline", "owner", "moved", "blockedBy"],
    },
  },
  EducationBoard: {
    epicManagement: false,
    sprints: false,
    milestoneBanner: false,
    githubMirror: false,
    domain: false,
    display: {
      ...STANDARD.display,
      groupBy: ["status", "offering", "owner"],
      listColumns: ["offering", "status", "deadline", "owner"],
    },
  },
  AlumniOutreach: {
    epicManagement: false,
    rejectedStatuses: ["Backlog"],
    createStatus: "Todo",
    deadlineRequired: false,
    autoAssignOnProgress: true,
    sprints: false,
    autoArchive: "after-initiative-end",
    allowToBacklog: false,
    requiresAlum: true,
    views: ["board", "list"],
    milestoneBanner: false,
    githubMirror: false,
    domain: false,
    display: {
      groupBy: ["status", "initiative", "owner"],
      listColumns: ["alum", "initiative", "role", "status", "lastEmail", "owner"],
      hiddenWhenOff: ["Cancelled"],
      showDoneLabel: "Show declined",
    },
  },
};

export function policyKind(kind: string | null | undefined): PolicyKind {
  return kind === "CoreBoard" || kind === "EducationBoard" || kind === "AlumniOutreach" ? kind : "Standard";
}

export function boardPolicy(kind: string | null | undefined): BoardPolicy {
  const k = policyKind(kind);
  return { kind: k, statusLabels: statusLabelsFor(k), ...STANDARD, ...OVERRIDES[k] };
}

export function statusRejected(kind: string | null | undefined, status: TaskStatus): boolean {
  return boardPolicy(kind).rejectedStatuses.includes(status);
}

export function rejectedStatusMessage(kind: string | null | undefined, status: TaskStatus): string | null {
  return statusRejected(kind, status) ? `${status} is not used on this board` : null;
}
