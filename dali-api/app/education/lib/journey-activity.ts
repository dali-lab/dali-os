export type ModuleCellState = "done" | "in-progress" | "not-started";

type LabStatus = "InProgress" | "Submitted" | "Approved" | "ChangesRequested";

const LAB_STATUS_LABEL: Record<LabStatus, string> = {
  InProgress: "Lab started",
  Submitted: "Lab waiting for review",
  Approved: "Lab approved",
  ChangesRequested: "Lab needs changes",
};

export function moduleCell(
  activity: { done: boolean; lab: boolean; quiz: boolean; labStatus: LabStatus | null } | undefined,
  module: { hasLab: boolean; hasQuiz: boolean },
): { state: ModuleCellState; detail: string } {
  if (!activity) return { state: "not-started", detail: "Not started" };
  const parts: string[] = [];
  if (module.hasLab) {
    if (activity.labStatus) parts.push(LAB_STATUS_LABEL[activity.labStatus]);
    else if (activity.lab) parts.push("Lab done");
  }
  if (module.hasQuiz && activity.quiz) parts.push("Quiz passed");
  if (activity.done) return { state: "done", detail: ["Finished", ...parts].join(" · ") };
  if (parts.length > 0) return { state: "in-progress", detail: parts.join(" · ") };
  return { state: "not-started", detail: "Not started" };
}
