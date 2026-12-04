// MCP tool area: projects-extra. Aggregated into app/mcp/registry.ts.
// Each tool file here exports McpTool entries; list them in the array below.

import type { McpTool } from "../../registry";

import { GET_PROJECT_INFRASTRUCTURE_TOOL, runGetProjectInfrastructure } from "./get-project-infrastructure";
import { UPDATE_PROJECT_TOOL, runUpdateProject } from "./update-project";
import { MANAGE_STAFFING_TOOL, runManageStaffing } from "./manage-staffing";
import { FINALIZE_STAFFING_TOOL, runFinalizeStaffing } from "./finalize-staffing";
import { CORRECT_ASSIGNMENT_LEVEL_TOOL, runCorrectAssignmentLevel } from "./correct-assignment-level";
import { ARCHIVE_DONE_TASKS_TOOL, runArchiveDoneTasks } from "./archive-done-tasks";
import { LIST_ARCHIVED_TASKS_TOOL, runListArchivedTasks } from "./list-archived-tasks";
import { MANAGE_PROJECT_FILE_TOOL, runManageProjectFile } from "./manage-project-file";
import { LIST_BOARD_TASKS_TOOL, runListBoardTasks } from "./list-board-tasks";
import { GET_PROJECT_FILE_TOOL, runGetProjectFile } from "./get-project-file";
import {
  CREATE_PROJECT_FILE_UPLOAD_TOOL,
  runCreateProjectFileUpload,
  FINALIZE_PROJECT_FILE_UPLOAD_TOOL,
  runFinalizeProjectFileUpload,
} from "./project-file-upload";
import {
  LIST_PROJECT_CHART_STRINGS_TOOL,
  runListProjectChartStrings,
  SET_PROJECT_CHART_STRING_TOOL,
  runSetProjectChartString,
} from "./chart-strings";

export const PROJECTS_EXTRA_TOOLS: McpTool[] = [
  {
    def: GET_PROJECT_INFRASTRUCTURE_TOOL,
    run: (ctx, args) => runGetProjectInfrastructure(ctx, args as { projectId: string }),
    featureFlag: "infra-dashboard",
  },
  {
    def: LIST_BOARD_TASKS_TOOL,
    run: (ctx, args) => runListBoardTasks(ctx.user.id, args as Parameters<typeof runListBoardTasks>[1]),
  },
  {
    def: LIST_PROJECT_CHART_STRINGS_TOOL,
    run: (ctx, args) => runListProjectChartStrings(ctx.user.id, args as any),
  },
  {
    def: SET_PROJECT_CHART_STRING_TOOL,
    run: (ctx, args) => runSetProjectChartString(ctx.user.id, args as any),
  },
  {
    def: UPDATE_PROJECT_TOOL,
    run: (ctx, args) => runUpdateProject(ctx.user.id, args as any),
  },
  {
    def: MANAGE_STAFFING_TOOL,
    run: (ctx, args) => runManageStaffing(ctx.user.id, args as any, ctx),
  },
  {
    def: FINALIZE_STAFFING_TOOL,
    run: (ctx, args) => runFinalizeStaffing(ctx.user.id, args as any),
  },
  {
    def: CORRECT_ASSIGNMENT_LEVEL_TOOL,
    run: (ctx, args) => runCorrectAssignmentLevel(ctx.user.id, args as any),
  },
  {
    def: ARCHIVE_DONE_TASKS_TOOL,
    run: (ctx, args) => runArchiveDoneTasks(ctx.user.id, args as any, ctx.request),
  },
  {
    def: LIST_ARCHIVED_TASKS_TOOL,
    run: (ctx, args) => runListArchivedTasks(ctx.user.id, args as any),
  },
  {
    def: MANAGE_PROJECT_FILE_TOOL,
    run: (ctx, args) => runManageProjectFile(ctx.user.id, args as any),
  },
  {
    def: GET_PROJECT_FILE_TOOL,
    run: (ctx, args) => runGetProjectFile(ctx.user.id, args as any),
  },
  {
    def: CREATE_PROJECT_FILE_UPLOAD_TOOL,
    run: (ctx, args) => runCreateProjectFileUpload(ctx.user.id, args as any),
  },
  {
    def: FINALIZE_PROJECT_FILE_UPLOAD_TOOL,
    run: (ctx, args) => runFinalizeProjectFileUpload(ctx.user.id, args as any),
  },
];
