import { describe, expect, it } from "vitest";
import { milestoneIntent, parseMilestoneForm } from "../milestones-input";

function parse(fields: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return milestoneIntent.safeParse(parseMilestoneForm(form));
}

describe("milestone update intent", () => {
  it("reads show on projects as a boolean", () => {
    const on = parse({ intent: "update", id: "m1", showOnProjects: "true" });
    const off = parse({ intent: "update", id: "m1", showOnProjects: "false" });
    expect(on.success && on.data).toMatchObject({ showOnProjects: true });
    expect(off.success && off.data).toMatchObject({ showOnProjects: false });
  });

  it("leaves it unset when absent and rejects other values", () => {
    const none = parse({ intent: "update", id: "m1", title: "x" });
    expect(none.success && "showOnProjects" in none.data && none.data.showOnProjects).toBeFalsy();
    expect(parse({ intent: "update", id: "m1", showOnProjects: "maybe" }).success).toBe(false);
  });
});
