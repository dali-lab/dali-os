import type { PillTone } from "~/components/ui/Pill";
import type { ProjectStatus } from "~/projects/lib/project-lifecycle";
import { PROJECT_STATUS_PILL } from "~/projects/lib/status-pill";

export const PROJECT_STATUS_TONES: Record<ProjectStatus, PillTone> = {
  Active: "success",
  Paused: "warning",
  Archived: "neutral",
};

export function StatusBadge({ status }: { status: ProjectStatus }) {
  return <span className={PROJECT_STATUS_PILL[status]}>{status}</span>;
}
