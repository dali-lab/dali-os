// MCP prompt `sprint-planning` — drafts the next sprint for a project. The
// prompt instructs the model to read the board resource + backlog + epics
// and produce a candidate sprint plan.

import type { PromptDefinition } from "./types";

export const SPRINT_PLANNING_PROMPT: PromptDefinition = {
  name: "sprint-planning",
  description:
    "Draft a candidate next sprint for a project: pick tasks from the backlog, balance assignees, suggest a goal.",
  arguments: [
    {
      name: "projectId",
      description: "Project.id (as returned by list_projects).",
      required: true,
    },
  ],
  build(args) {
    const projectId = args.projectId;
    return [
      {
        role: "user",
        content: {
          type: "text",
          text: [
            `Plan the next sprint for project ${projectId}. Use the dalios MCP tools:`,
            "",
            `1. Call \`list_sprints\` with projectId="${projectId}" for the board's sprints. Each board sets its own sprint boundaries, so use the next sprint's startsOn, endsOn and dueDefault as given. If the board has no sprints (anchor None), say so and plan by deadline instead.`,
            `2. Read resource \`dali://projects/${projectId}/board\` for current sprint state, including carryCount on tasks carried over from earlier sprints.`,
            `3. Read resource \`dali://projects/${projectId}/backlog\` for work not planned in a sprint.`,
            `4. Call \`list_epics\` with projectId="${projectId}" to ground the plan in roadmap priorities.`,
            `5. Call \`get_project\` for the current-term roster.`,
            "",
            "Then draft a sprint plan with:",
            "",
            `- **Sprint goal** — one sentence, ties to the most important open epic.`,
            `- **Sprint window** — the next sprint's startsOn to endsOn from \`list_sprints\`, and its default deadline.`,
            "- **Candidate tasks** — 8–15 cards from the backlog and from tasks carried over (high carryCount first), prioritized; for each: title, suggested assignee(s), domain, why it belongs.",
            "- **Risks** — anything that would block the sprint (unassigned domain, blocked dependency, stale info).",
            "",
            "Planning a task into the sprint means \`manage_task\` update with sprintStartsOn (the sprint's startsOn); it then gets the sprint's default deadline unless it already has its own. Do NOT call `manage_task` yet — produce the plan as a markdown proposal for the user to review.",
          ].join("\n"),
        },
      },
    ];
  },
};
