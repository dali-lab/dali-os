import { describe, expect, it } from "vitest";
import { planNeonAccess } from "../neon-access";

const base = { staffed: [], formerlyStaffed: [], members: [], invited: [], grants: [] };

describe("planNeonAccess", () => {
  it("invites staffed people who aren't in the org or invited, and grants them", () => {
    const plan = planNeonAccess({ ...base, staffed: ["Ada@Example.edu", "lynn@example.edu"], members: [{ email: "lynn@example.edu", role: "collaborator" }] });
    expect(plan.invite).toEqual(["ada@example.edu"]);
    expect(plan.grant).toEqual(["ada@example.edu", "lynn@example.edu"]);
  });

  it("doesn't invite someone with a pending invitation", () => {
    expect(planNeonAccess({ ...base, staffed: ["ada@example.edu"], invited: ["ADA@example.edu"] }).invite).toEqual([]);
  });

  it("changes nothing when everyone already has access", () => {
    const plan = planNeonAccess({
      ...base,
      staffed: ["ada@example.edu"],
      members: [{ email: "ada@example.edu", role: "collaborator" }],
      grants: [{ id: "perm-1", email: "ada@example.edu" }],
    });
    expect(plan).toEqual({ invite: [], grant: [], revoke: [] });
  });

  it("revokes people who left the team", () => {
    const plan = planNeonAccess({
      ...base,
      staffed: ["ada@example.edu"],
      formerlyStaffed: ["alan@example.edu"],
      grants: [{ id: "p1", email: "ada@example.edu" }, { id: "p2", email: "Alan@Example.edu" }],
    });
    expect(plan.revoke).toEqual([{ id: "p2", email: "Alan@Example.edu" }]);
  });

  it("leaves grants alone for people who were never staffed on the project", () => {
    const plan = planNeonAccess({ ...base, grants: [{ id: "p1", email: "systems@example.edu" }] });
    expect(plan.revoke).toEqual([]);
  });

  it("never revokes someone who is staffed again this term", () => {
    const plan = planNeonAccess({ ...base, staffed: ["alan@example.edu"], formerlyStaffed: ["alan@example.edu"], grants: [{ id: "p1", email: "alan@example.edu" }] });
    expect(plan.revoke).toEqual([]);
  });

  it.each(["admin", "owner", "Admin"])("never revokes an org %s", (role) => {
    const plan = planNeonAccess({
      ...base,
      formerlyStaffed: ["core@example.edu"],
      members: [{ email: "core@example.edu", role }],
      grants: [{ id: "p1", email: "core@example.edu" }],
    });
    expect(plan.revoke).toEqual([]);
  });
});
