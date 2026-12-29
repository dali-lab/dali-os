import { NEW_TASK_PARAM } from "~/projects/progress/new-task/events";
import { PARAMS, parseSide } from "~/projects/progress/state";

export const PROJECT_TABS = ["overview", "progress", "drive", "mentorship"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];
export const DEFAULT_PROJECT_TAB: ProjectTab = "overview";

const OLD_TAB_NAMES: Record<string, ProjectTab> = { details: "overview", board: "progress" };

export function parseProjectTab(value: string | null): ProjectTab {
  return PROJECT_TABS.find((t) => t === value) ?? OLD_TAB_NAMES[value ?? ""] ?? DEFAULT_PROJECT_TAB;
}

const BOARD_PARAMS = [PARAMS.view, PARAMS.sprint, PARAMS.epic, PARAMS.story, NEW_TASK_PARAM];

/** Task links and saved board links often name no tab. Returns the same address on Progress, or null when it needs none. */
export function boardLinkOnProgress(url: URL): string | null {
  const params = new URLSearchParams(url.search);
  if (params.has("tab")) return null;
  if (!parseSide(params) && !BOARD_PARAMS.some((key) => params.has(key))) return null;
  params.set("tab", "progress");
  return `${url.pathname}?${params}`;
}
