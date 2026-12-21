import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {}, Prisma: { JsonNull: null, DbNull: null } }));

import { MANAGE_STORY_TOOL } from "../manage-story";

describe("manage_story schema", () => {
  it("has no priority input and does not mention one", () => {
    const schema = MANAGE_STORY_TOOL.def.inputSchema;
    expect(schema.properties).not.toHaveProperty("priority");
    expect(schema.additionalProperties).toBe(false);
    expect(MANAGE_STORY_TOOL.def.description).not.toMatch(/priority/i);
  });
});
