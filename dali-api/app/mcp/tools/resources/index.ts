// MCP tool area: Resources. Aggregated into app/mcp/registry.ts.

import type { McpTool } from "../../registry";
import {
  GET_RESOURCES_PAGE_TOOL,
  LIST_RESOURCES_PAGES_TOOL,
  runGetResourcesPage,
  runListResourcesPages,
} from "./hubs";

export const RESOURCES_TOOLS: McpTool[] = [
  { def: LIST_RESOURCES_PAGES_TOOL, featureFlag: "resources", run: (ctx) => runListResourcesPages(ctx) },
  {
    def: GET_RESOURCES_PAGE_TOOL,
    featureFlag: "resources",
    run: (ctx, args) => runGetResourcesPage(ctx, args as Parameters<typeof runGetResourcesPage>[1]),
  },
];
