import type { ComponentType } from "react";
import type { SideKind } from "../state";
import { EpicPanel } from "./EpicPanel";
import { StoryPanel } from "./StoryPanel";
import { TaskPanel } from "./TaskPanel";
import type { SidePanelBodyProps } from "./props";

export const SIDE_PANEL_TITLES: Record<SideKind, string> = { task: "Task", story: "Story", epic: "Epic" };

export const SIDE_PANELS: Record<SideKind, ComponentType<SidePanelBodyProps>> = {
  task: TaskPanel,
  story: StoryPanel,
  epic: EpicPanel,
};
