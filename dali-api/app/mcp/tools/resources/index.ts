// MCP tool area: Resources. Aggregated into app/mcp/registry.ts.

import type { McpTool } from "../../registry";
import {
  GET_RESOURCES_PAGE_TOOL,
  LIST_RESOURCES_PAGES_TOOL,
  MANAGE_RESOURCES_PAGE_TOOL,
  runGetResourcesPage,
  runListResourcesPages,
  runManageResourcesPage,
} from "./hubs";

export const RESOURCES_TOOLS: McpTool[] = [
  { def: LIST_RESOURCES_PAGES_TOOL, run: (ctx) => runListResourcesPages(ctx) },
  {
    def: GET_RESOURCES_PAGE_TOOL,
    run: (ctx, args) => runGetResourcesPage(ctx, args as Parameters<typeof runGetResourcesPage>[1]),
  },
  {
    def: MANAGE_RESOURCES_PAGE_TOOL,
    run: (ctx, args) => runManageResourcesPage(ctx, args as Parameters<typeof runManageResourcesPage>[1]),
  },
];
