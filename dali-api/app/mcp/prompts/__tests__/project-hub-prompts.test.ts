import { describe, it, expect } from "vitest";

import { SPRINT_PLANNING_PROMPT } from "~/mcp/prompts/sprint-planning";
import { STANDUP_PROMPT } from "~/mcp/prompts/standup";
import { RETRO_PROMPT } from "~/mcp/prompts/retro";

describe("project hub prompts", () => {
  it("each prompt declares projectId as required", () => {
    for (const prompt of [SPRINT_PLANNING_PROMPT, STANDUP_PROMPT, RETRO_PROMPT]) {
      const projectIdArg = prompt.arguments.find((a) => a.name === "projectId");
      expect(projectIdArg?.required).toBe(true);
    }
  });

  it("sprint-planning reads the board's own sprints instead of a fixed length", () => {
    const msgs = SPRINT_PLANNING_PROMPT.build({ projectId: "proj-abc" });
    const text = msgs[0].content.text;
    expect(SPRINT_PLANNING_PROMPT.arguments.map((a) => a.name)).toEqual(["projectId"]);
    expect(text).toContain("proj-abc");
    expect(text).toContain("list_sprints");
    expect(text).toContain("sprintStartsOn");
    expect(text).toContain("carryCount");
    expect(text).not.toContain("-day window");
    expect(text).toContain("dali://projects/proj-abc/board");
  });

  it("standup uses completedAt and the current sprint", () => {
    const text = STANDUP_PROMPT.build({ projectId: "p1" })[0].content.text;
    expect(text).toContain("completedAt");
    expect(text).toContain("current: true");
  });

  it("retro reads per-board sprints and carry counts", () => {
    const text = RETRO_PROMPT.build({ projectId: "p1" })[0].content.text;
    expect(text).toContain("sprintStartsOn");
    expect(text).toContain("carryCount");
    expect(text).not.toContain("one-week bands");
  });

  it("standup interpolates projectId", () => {
    const msgs = STANDUP_PROMPT.build({ projectId: "p1" });
    expect(msgs[0].content.text).toContain("dali://projects/p1/board");
  });

  it("retro falls back to 'most recent' wording when sprint is omitted", () => {
    const msgs = RETRO_PROMPT.build({ projectId: "p1" });
    expect(msgs[0].content.text).toContain("most recent");
  });
});
