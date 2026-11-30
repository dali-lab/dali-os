import { describe, expect, it } from "vitest";
import { moreAboutRows } from "../MemberProfileView";

const member = { netId: "f00abcd", hometown: null, birthday: null, dietaryRestrictions: "Vegetarian" } as never;

describe("moreAboutRows", () => {
  it("lists only the filled fields to someone who can't edit", () => {
    expect(moreAboutRows(member)).toEqual([
      { field: "netId", label: "NetID", value: "f00abcd" },
      { field: "dietaryRestrictions", label: "Dietary", value: "Vegetarian" },
    ]);
  });

  it("keeps every field, empty ones included, for someone who can add them", () => {
    expect(moreAboutRows(member, true).map((r) => r.label)).toEqual(["NetID", "Hometown", "Birthday", "Dietary"]);
  });
});
