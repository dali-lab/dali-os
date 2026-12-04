import { describe, expect, it } from "vitest";
import { isPeopleListOperation, withoutServiceUsers } from "~/lib/service-user-filter";

describe("isPeopleListOperation", () => {
  it.each([
    ["User", "findMany", true],
    ["User", "count", true],
    ["User", "findFirst", true],
    ["User", "groupBy", true],
    ["DALIMember", "findMany", true],
    ["DALIMember", "aggregate", true],
    ["User", "findUnique", false],
    ["User", "update", false],
    ["User", "create", false],
    ["Project", "findMany", false],
  ])("%s.%s is %s", (model, op, expected) => {
    expect(isPeopleListOperation(model, op)).toBe(expected);
  });
});

describe("withoutServiceUsers", () => {
  it("adds isService false to a User query with no where", () => {
    expect(withoutServiceUsers("User", { take: 5 })).toEqual({ take: 5, where: { isService: false } });
    expect(withoutServiceUsers("User", undefined)).toEqual({ where: { isService: false } });
  });

  it("filters DALIMember through its user", () => {
    expect(withoutServiceUsers("DALIMember", {})).toEqual({ where: { user: { isService: false } } });
  });

  it("keeps the caller's where and ANDs the exclusion, so OR clauses stay intact", () => {
    const where = { OR: [{ firstName: "Ada" }, { lastName: "Lovelace" }] };
    expect(withoutServiceUsers("User", { where })).toEqual({ where: { AND: [where, { isService: false }] } });
  });

  it("leaves the query alone when it names isService", () => {
    const args = { where: { isService: true } };
    expect(withoutServiceUsers("User", args)).toBe(args);
    const nested = { where: { user: { isService: true } } };
    expect(withoutServiceUsers("DALIMember", nested)).toBe(nested);
  });

  it("keeps a where that already filters on a user relation", () => {
    const where = { user: { firstName: "Ada" } };
    expect(withoutServiceUsers("DALIMember", { where })).toEqual({
      where: { AND: [where, { user: { isService: false } }] },
    });
  });
});
