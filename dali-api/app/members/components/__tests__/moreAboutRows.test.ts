import { describe, expect, it } from "vitest";
import { memberEmails, moreAboutRows } from "../profile-rows";

const member = {
  daliEmail: "ada@dali.dartmouth.edu",
  dartmouthEmail: null,
  personalEmail: null,
  preferredEmail: null,
  phoneNumber: null,
  netId: "f00abcd",
  hometown: null,
  birthday: null,
  dietaryRestrictions: "Vegetarian",
};
const of = (over: object = {}) => ({ ...member, ...over }) as never;

describe("moreAboutRows", () => {
  it("lists only the filled fields", () => {
    expect(moreAboutRows(of()).map((r) => r.text)).toEqual(["NetID: f00abcd", "Dietary: Vegetarian"]);
  });

  it("writes the birthday out", () => {
    expect(moreAboutRows(of({ birthday: "1815-12-10T00:00:00.000Z" })).find((r) => r.field === "birthday")!.text).toContain("December 10");
  });

  it("keeps the addresses that aren't primary here", () => {
    expect(moreAboutRows(of({ personalEmail: "ada@example.com", preferredEmail: "ada@example.com" }))[0].text).toBe("Also: ada@dali.dartmouth.edu");
  });
});

describe("memberEmails", () => {
  it("puts the preferred address first, whatever its case, and the DALI one first otherwise", () => {
    expect(memberEmails(of({ personalEmail: "ada@example.com", preferredEmail: "Ada@Example.com" }))).toEqual(["ada@example.com", "ada@dali.dartmouth.edu"]);
    expect(memberEmails(of({ personalEmail: "ada@example.com" }))[0]).toBe("ada@dali.dartmouth.edu");
  });
});
