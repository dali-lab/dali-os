import type { McpTool, McpCtx } from "../../registry";
import { McpInvalidError, requireForAction } from "../../errors";
import { CREATE_TASK_PROPERTIES, runCreateTask } from "../create-task";
import { UPDATE_TASK_PROPERTIES, runUpdateTask } from "../update-task";
import { UPDATE_TASK_STATUS_PROPERTIES, runUpdateTaskStatus } from "../update-task-status";
import { runDeleteTask } from "../delete-task";
import { SET_TASK_CHECKLIST_PROPERTIES, runSetTaskChecklist } from "../set-task-checklist";
import { LINK_TASK_TO_GITHUB_PROPERTIES, runLinkTaskToGithub } from "../link-task-to-github";
import { runUnlinkTaskFromGithub } from "../unlink-task-from-github";
import { runAddTaskComment } from "../add-task-comment";
import { refuseOutreachBoard } from "../outreach-guard";
import { runAcknowledgeAttention } from "../acknowledge-attention";
import { runManageTaskFiles } from "../projects-extra/manage-task-files";

const ACTIONS = ["create", "update", "set_status", "set_checklist", "delete", "link_github", "unlink_github", "comment", "link_file", "unlink_file", "acknowledge_attention"] as const;

const MANAGE_TASK_DEF = {
  name: "manage_task",
  description: `Create and edit project or Core tasks. Pass \`action\`:
- \`create\`: file a task at the end of its column. Requires title, plus projectId unless board is set. With no status, no dueAt and no sprint it goes to Backlog. Outside Backlog it is planned in sprintStartsOn (or sprintNumber), else the sprint containing its dueAt, else the board's current sprint; with no dueAt it gets that sprint's default deadline (dueAtDefault true). Optional offeringId, dependsOn (task ids in the same project it waits on) and mirrorToGithubRepo (one of the project's repoUrls).
- \`update\`: edit title, description, priority, startsAt, dueAt, epicId, storyId, domainId, offeringId, assigneeUserIds, dependsOn (task ids in the same project; full replacement set), or move it with sprintStartsOn (YYYY-MM-DD from list_sprints) or sprintNumber; empty sprintStartsOn sends it to Backlog. Requires taskId. Omit a field to keep it; empty string clears it. A default deadline moves with the task's sprint; a dueAt you set stays. A story pins its epic.
- \`set_status\`: move a task to another column, e.g. Done. Requires taskId, status. Assignees can do this too. With product tracking on, moving an unassigned task to InProgress assigns the caller (autoAssigned in the result).
- \`set_checklist\`: replace the whole checklist. Requires taskId, items (empty array clears). Assignees can do this too.
- \`delete\`: hard-delete a task with its assignees and comments. Requires taskId. Prefer status Cancelled to keep history.
- \`link_github\`: mirror a task to a new GitHub issue. Requires taskId, repo (one of the project's repoUrls).
- \`unlink_github\`: stop mirroring; the GitHub issue stays. Requires taskId.
- \`comment\`: add a comment. Requires taskId, body. Assignees can do this too.
- \`link_file\`: attach a project file to the task (idempotent). Requires taskId, fileId.
- \`unlink_file\`: detach the file; the file itself stays. Requires taskId, fileId.
Everything except set_status, set_checklist, comment and acknowledge_attention needs Core or project-member access.`,
  inputSchema: {
    type: "object" as const,
    properties: {
      action: { type: "string", enum: [...ACTIONS], description: "Operation to perform." },
      ...CREATE_TASK_PROPERTIES,
      ...UPDATE_TASK_PROPERTIES,
      dependsOn: {
        ...UPDATE_TASK_PROPERTIES.dependsOn,
        description: "create: ids of tasks in the same project it waits on. update: the full replacement set (empty array clears; omit to keep). A task is blocked while any of them is not Done or Cancelled.",
      },
      status: {
        ...UPDATE_TASK_STATUS_PROPERTIES.status,
        description: "set_status: the target column. create: defaults to Todo when dueAt is set, otherwise Backlog.",
      },
      items: { ...SET_TASK_CHECKLIST_PROPERTIES.items, description: "set_checklist: the whole checklist." },
      repo: LINK_TASK_TO_GITHUB_PROPERTIES.repo,
      body: { type: "string", minLength: 1, maxLength: 10_000, description: "comment: the comment text." },
      fileId: {
        type: "string",
        minLength: 1,
        description: "link_file, unlink_file: ProjectFile.id. Must belong to the task's project and not be archived.",
      },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

const ACTION_REQUIRED: Record<(typeof ACTIONS)[number], string[]> = {
  create: ["title"],
  update: ["taskId"],
  set_status: ["taskId", "status"],
  set_checklist: ["taskId", "items"],
  delete: ["taskId"],
  link_github: ["taskId", "repo"],
  unlink_github: ["taskId"],
  comment: ["taskId", "body"],
  link_file: ["taskId", "fileId"],
  unlink_file: ["taskId", "fileId"],
  acknowledge_attention: ["taskId"],
};

function pick(args: Record<string, unknown>, keys: string[]): any {
  return Object.fromEntries(keys.filter((k) => args[k] !== undefined).map((k) => [k, args[k]]));
}

const CREATE_KEYS = Object.keys(CREATE_TASK_PROPERTIES);
const UPDATE_KEYS = Object.keys(UPDATE_TASK_PROPERTIES);

async function run(ctx: McpCtx, args: Record<string, unknown>) {
  const action = args.action as string;
  requireForAction(action, args, ACTION_REQUIRED);
  await refuseOutreachBoard(args);
  const id = ctx.user.id;
  switch (action) {
    case "create":
      return runCreateTask(id, pick(args, CREATE_KEYS));
    case "update":
      return runUpdateTask(id, pick(args, UPDATE_KEYS));
    case "set_status":
      return runUpdateTaskStatus(id, pick(args, ["taskId", "status"]));
    case "set_checklist":
      return runSetTaskChecklist(id, pick(args, ["taskId", "items"]));
    case "delete":
      return runDeleteTask(id, pick(args, ["taskId"]), ctx);
    case "link_github":
      return runLinkTaskToGithub(id, pick(args, ["taskId", "repo"]));
    case "unlink_github":
      return runUnlinkTaskFromGithub(id, pick(args, ["taskId"]));
    case "comment":
      return runAddTaskComment(id, pick(args, ["taskId", "body"]));
    case "acknowledge_attention":
      return runAcknowledgeAttention(id, pick(args, ["taskId"]));
    case "link_file":
    case "unlink_file":
      return runManageTaskFiles(id, {
        action: action === "link_file" ? "link" : "unlink",
        taskId: args.taskId as string,
        fileId: args.fileId as string,
      });
    default:
      throw new McpInvalidError(`Unknown action '${action}'`);
  }
}

export const MANAGE_TASK_TOOL: McpTool = { def: MANAGE_TASK_DEF, run };
