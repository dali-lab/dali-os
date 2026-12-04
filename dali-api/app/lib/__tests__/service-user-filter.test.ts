import { describe, expect, it } from "vitest";
import { isPeopleListOperation, withoutServiceUsers } from "~/lib/service-user-filter";

describe("isPeopleListOperation", () => {
  it.each([
    ["User", "findMany", true],
    ["User", "count", true],
    ["User", "findFirst", true],
    ["User", "groupBy", true],
    ["User", "findFirstOrThrow", true],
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

  it("still filters when isService only appears inside a string value", () => {
    const where = { firstName: 'x "isService" y' };
    expect(withoutServiceUsers("User", { where })).toEqual({ where: { AND: [where, { isService: false }] } });
  });

  it("finds isService inside nested arrays", () => {
    const args = { where: { OR: [{ firstName: "Ada" }, { isService: true }] } };
    expect(withoutServiceUsers("User", args)).toBe(args);
  });

  it("keeps a where that already filters on a user relation", () => {
    const where = { user: { firstName: "Ada" } };
    expect(withoutServiceUsers("DALIMember", { where })).toEqual({
      where: { AND: [where, { user: { isService: false } }] },
    });
  });

  it("leaves by-id lookups alone so service users resolve as authors and recipients", () => {
    for (const where of [
      { id: "u1" },
      { id: { in: ["u1", "u2"] } },
      { id: { equals: "u1" } },
      { AND: [{ id: { in: ["u1"] } }, { firstName: "Ada" }] },
      { AND: { id: "u1" } },
    ]) {
      const args = { where };
      expect(withoutServiceUsers("User", args)).toBe(args);
    }
  });

  it("leaves DALIMember lookups by user id alone", () => {
    const args = { where: { userId: { in: ["u1"] } } };
    expect(withoutServiceUsers("DALIMember", args)).toBe(args);
  });

  it("still filters when id only appears under OR or NOT, or as a negation", () => {
    for (const where of [{ OR: [{ id: "u1" }, { firstName: "Ada" }] }, { NOT: { id: "u1" } }, { id: { not: "u1" } }]) {
      expect(withoutServiceUsers("User", { where })).toEqual({ where: { AND: [where, { isService: false }] } });
    }
  });
});
