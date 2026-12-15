import { resolvePageGeneralAccess } from "~/lib/pageAccess.server";
import type { NotebookWho } from "~/components/notebooks/notebook-picker";

export async function whoCanOpen(page: Parameters<typeof resolvePageGeneralAccess>[0]): Promise<NotebookWho> {
  if (page.workspaceType === "Project") return "project";
  if (page.workspaceType === "Core") return "core";
  return (await resolvePageGeneralAccess(page)).linkAccess === "LabMembers" ? "lab" : "invited";
}
