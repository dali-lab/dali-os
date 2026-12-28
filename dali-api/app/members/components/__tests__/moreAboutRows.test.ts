import { describe, expect, it, vi } from "vitest";
import { moreAboutRows } from "../MemberProfileView";

const member = { minors: ["Studio Art"], netId: "f00abcd", hometown: null, birthday: null, dietaryRestrictions: "Vegetarian" } as never;

describe("moreAboutRows", () => {
  it("lists only the filled fields; empty ones are added from Edit profile", () => {
    expect(moreAboutRows(member)).toEqual([
      { field: "minors", label: "Minors", value: "Studio Art" },
      { field: "netId", label: "NetID", value: "f00abcd" },
      { field: "dietaryRestrictions", label: "Dietary", value: "Vegetarian" },
    ]);
  });

  it("formats the birthday the same on the server and in any browser locale", () => {
    const spy = vi.spyOn(Date.prototype, "toLocaleDateString");
    const rows = moreAboutRows({ ...(member as object), birthday: "1815-12-10T00:00:00.000Z" } as never);
    expect(rows.find((r) => r.field === "birthday")?.value).toBe("December 10, 1815");
    expect(spy.mock.calls.every(([locale]) => locale === "en-US")).toBe(true);
    spy.mockRestore();
  });
});
