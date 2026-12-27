import type { StatusMeaning } from "~/lib/status-meaning";
import { Pill } from "~/components/ui/Pill";
import type { ProjectStatus } from "~/projects/lib/project-lifecycle";

export const PROJECT_STATUS_TONES: Record<ProjectStatus, StatusMeaning> = {
  Active: "active",
  Paused: "waiting",
  Archived: "unset",
};

export function StatusBadge({ status }: { status: ProjectStatus }) {
  return (
    <Pill dot={PROJECT_STATUS_TONES[status]}>
      {status}
    </Pill>
  );
}
