import { getOrCreateKindBoard } from "~/projects/lib/kind-board.server";

export function getAlumniOutreachProject(): Promise<{ id: string; name: string }> {
  return getOrCreateKindBoard({ name: "Alumni outreach", kind: "AlumniOutreach", sprintAnchor: "None" });
}
