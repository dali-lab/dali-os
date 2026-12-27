// MCP prompt `retro` — drafts a sprint retrospective from a closed sprint.

import type { PromptDefinition } from "./types";

export const RETRO_PROMPT: PromptDefinition = {
  name: "retro",
  description:
    "Draft a sprint retrospective: what shipped, what slipped, what to try differently next sprint.",
  arguments: [
    {
      name: "projectId",
      description: "Project.id.",
      required: true,
    },
    {
      name: "sprint",
      description:
        "Sprint label to retro, e.g. \"Sprint 3\". If omitted, retro the most recently ended sprint.",
      required: false,
    },
  ],
  build(args) {
    const projectId = args.projectId;
    const sprintHint = args.sprint
      ? `for ${args.sprint}`
      : "for the most recent sprint (find it via list_sprints and pick the latest past sprint)";
    return [
      {
        role: "user",
        content: {
          type: "text",
          text: [
            `Draft a retrospective ${sprintHint} on project ${projectId}. Each board sets its own sprint boundaries (Sprint 1..N per term, usually a week); a task belongs to the sprint in its sprintStartsOn. Use the dalios MCP tools:`,
            "",
            `1. Call \`list_sprints\` with projectId="${projectId}" for the board's sprints (startsOn, endsOn, taskCount, doneCount, carriedCount) and pick the target sprint.`,
            `2. Read resource \`dali://projects/${projectId}/board\` for the full task snapshot grouped by sprint.`,
            "",
            "Then write a retrospective with:",
            "",
            "- **What we shipped** — count and titles of tasks in the sprint with completedAt inside its dates.",
            "- **What slipped** — tasks still in Todo/InProgress at the end, or Cancelled mid-sprint. Note likely cause from titles/assignees.",
            "- **Carryover** — concrete cards to roll into the next sprint, noting each one's carryCount; repeat carryovers need a reason.",
            "- **Process notes** — anything visible from the board about workload balance, domain coverage, or assignee load.",
            "- **Try next sprint** — 2–3 small, specific changes (not platitudes).",
            "",
            "Keep it under ~300 words. If you can't tell something from the data, say so instead of inventing.",
          ].join("\n"),
        },
      },
    ];
  },
};
