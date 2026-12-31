import { ChartGantt, Heart, HardDrive, Info, type LucideIcon } from "lucide-react";
import type { ProjectTab } from "~/projects/lib/project-tabs";

export const PROJECT_TAB_LABELS: Record<ProjectTab, string> = {
  overview: "Overview",
  progress: "Progress",
  drive: "Drive",
  mentorship: "Mentorship",
};
export const PROJECT_TAB_ICONS: Record<ProjectTab, LucideIcon> = {
  overview: Info,
  progress: ChartGantt,
  drive: HardDrive,
  mentorship: Heart,
};
