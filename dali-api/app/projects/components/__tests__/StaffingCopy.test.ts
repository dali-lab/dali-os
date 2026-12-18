import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("staffing copy", () => {
  it.each(["MemberCard", "RoleBadge", "StaffingBoard", "StaffingPlanCard", "BidModal"])("%s has no em dashes in user-facing strings", (file) => {
    const src = readFileSync(join(process.cwd(), `app/projects/components/${file}.tsx`), "utf8");
    const code = src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
    expect(code.filter((l) => l.includes("\u2014"))).toEqual([]);
  });
});
