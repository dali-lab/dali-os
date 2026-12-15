import type { McpTool } from "../../registry";
import { LIST_ALUMNI_ROSTER_MCP_TOOL } from "./list-alumni-roster";
import { LIST_OUTREACH_ALUMNI_MCP_TOOL } from "./list-outreach-alumni";
import { MANAGE_ALUMNI_INITIATIVE_MCP_TOOL } from "./manage-alumni-initiative";
import { MANAGE_OUTREACH_ALUM_MCP_TOOL } from "./manage-outreach-alum";

export const ALUMNI_TOOLS: McpTool[] = [
  LIST_ALUMNI_ROSTER_MCP_TOOL,
  LIST_OUTREACH_ALUMNI_MCP_TOOL,
  MANAGE_OUTREACH_ALUM_MCP_TOOL,
  MANAGE_ALUMNI_INITIATIVE_MCP_TOOL,
];
