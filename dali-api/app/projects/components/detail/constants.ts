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
export const ACTIVITY_LABELS: Record<string, string> = {
  "projectFile.create": "added a file",
  "projectFile.partner-visibility": "changed a file's partner sharing",
  "page.partner-visibility": "changed a document's partner sharing",
  "page.public-visibility": "changed the public write-up",
  "project.showcase-status": "changed the public showcase status",
  "project.assignment.level": "changed a team member's level",
  "partner.project.link": "linked a partner organization",
  "partner.project.update": "updated partnership dates",
  "partner.project.unlink": "unlinked a partner organization",
};
