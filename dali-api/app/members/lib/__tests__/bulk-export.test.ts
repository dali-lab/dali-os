import { describe, expect, it } from "vitest";
import { emailList, membersCsv, rangeIds, selectedRows } from "../bulk-export";
import type { MemberRow } from "~/members/components/MembersTable";

const row = (id: string, over: Partial<MemberRow> = {}): MemberRow => ({
  id,
  firstName: `F${id}`,
  lastName: `L${id}`,
  email: `${id}@x.edu`,
  pronouns: null,
  classYear: 2027,
  gradProgram: null,
  photoUrl: null,
  isStaff: false,
  coreTitles: [],
  domainRoles: [],
  createdAt: "2020-01-01T00:00:00Z",
  onboardedAt: null,
  birthday: null,
  cells: {},
  hasWarning: false,
  ...over,
});

describe("bulk export helpers", () => {
  it("selects only the chosen rows, in table order", () => {
    expect(selectedRows([row("a"), row("b"), row("c")], new Set(["c", "a"])).map((r) => r.id)).toEqual(["a", "c"]);
  });

  it("lists distinct emails and skips people without one", () => {
    const rows = [row("a"), row("b", { email: null }), row("c", { email: "a@x.edu" })];
    expect(emailList(rows)).toEqual(["a@x.edu"]);
  });

  it("builds a csv with roles and domains and neutralises formulas", () => {
    const csv = membersCsv([
      row("a", {
        firstName: "=cmd",
        coreTitles: ["Hiring Lead"],
        isStaff: true,
        domainRoles: [{ domainName: "UIUX", level: "P1" }],
      }),
    ]);
    const [header, line] = csv.trim().split("\r\n");
    expect(header).toBe("First name,Last name,Email,Class year,Roles,Domains");
    expect(line).toBe("'=cmd,La,a@x.edu,2027,Hiring Lead; Staff,UIUX");
  });

  it("returns an inclusive range in either direction", () => {
    const ids = ["a", "b", "c", "d"];
    expect(rangeIds(ids, "b", "d")).toEqual(["b", "c", "d"]);
    expect(rangeIds(ids, "d", "b")).toEqual(["b", "c", "d"]);
    expect(rangeIds(ids, "zz", "b")).toEqual(["b"]);
  });
});
