import { describe, expect, it } from "vitest";
import { accessSummary, accessSummaryLine, ownAccess, ownAccessLine, teamAccess } from "../infra-access";
import type { RosterPerson } from "../vault-scope";
import { fleet } from "./fleet-fixture";

const roster: RosterPerson[] = [
  { userId: "1", name: "Ada Lovelace", email: "ada@example.edu" },
  { userId: "2", name: "Lynn Conway", email: "lynn@example.edu" },
  { userId: "3", name: "Radia Perlman", email: "radia@example.edu" },
  { userId: "4", name: "No Email", email: null },
];

const member = (email: string, status: -1 | 0 | 1 | 2, staffed = true) => ({
  id: email,
  email,
  name: null,
  status,
  type: 2,
  twoFactorEnabled: true,
  staffed,
});

const vault = (members: ReturnType<typeof member>[], missing: RosterPerson[] = []) => ({
  group: { id: "g", name: "Trail conditions map", externalId: null },
  members,
  collections: [
    { id: "c1", externalId: null, itemCount: 9, recentUses: 31 },
    { id: "c2", externalId: "x", itemCount: 5, recentUses: null },
  ],
  missing,
  noEmail: roster.filter((r) => !r.email),
  awaitingConfirm: 0,
});

describe("teamAccess", () => {
  it("is empty for a project with no providers", () => {
    expect(teamAccess(fleet(), roster)).toEqual({ neon: null, fly: null, vault: null });
  });

  it("counts Neon grants on every linked database", () => {
    const f = fleet({
      neonOrgId: "org",
      neonProjectIds: ["np-1", "np-2"],
      neonAccess: { grants: { "np-1": ["ada@example.edu", "lynn@example.edu"], "np-2": ["ada@example.edu"] } },
    });
    expect(teamAccess(f, roster).neon).toMatchObject({ have: 1, of: 4 });
  });

  it("leaves the Neon count unknown before the first sync", () => {
    const f = fleet({ neonOrgId: "org", neonProjectIds: ["np-1"] });
    expect(teamAccess(f, roster).neon).toMatchObject({ have: null, of: 4 });
  });

  it("names who is missing from the Fly org, matching emails in any case", () => {
    const f = fleet({
      flyOrgSlug: "trails",
      fly: { orgSlug: "trails", apps: [], memberEmails: ["ADA@example.edu", "radia@example.edu"] },
    });
    const fly = teamAccess(f, roster).fly!;
    expect(fly).toMatchObject({ have: 2, of: 4, orgSlug: "trails" });
    expect(fly.missing.map((p) => p.name)).toEqual(["Lynn Conway", "No Email"]);
  });

  it("hides only the Fly count when the members read failed", () => {
    const f = fleet({ flyOrgSlug: "trails", fly: { orgSlug: "trails", apps: [], memberEmails: null } });
    expect(teamAccess(f, roster).fly).toMatchObject({ have: null, missing: [] });
  });

  it("ignores members read from a different org", () => {
    const f = fleet({ flyOrgSlug: "trails", fly: { orgSlug: "other", apps: [], memberEmails: ["ada@example.edu"] } });
    expect(teamAccess(f, roster).fly!.have).toBeNull();
  });

  it("counts confirmed staffed members in the Vaultwarden group and names the gaps", () => {
    const f = fleet({
      vault: vault([member("ada@example.edu", 2), member("lynn@example.edu", 1), member("old@example.edu", 2, false)], [roster[2]]),
    });
    const v = teamAccess(f, roster).vault!;
    expect(v).toMatchObject({ have: 1, of: 4, group: { name: "Trail conditions map", collections: 2, items: 14 } });
    expect(v.notInGroup.map((p) => p.name)).toEqual(["Radia Perlman", "No Email"]);
    expect(v.notConfirmed.map((p) => p.email)).toEqual(["lynn@example.edu"]);
  });
});

describe("accessSummary", () => {
  it("reads like the card: Fly and Vaultwarden counts", () => {
    const f = fleet({
      flyOrgSlug: "trails",
      fly: { orgSlug: "trails", apps: [], memberEmails: ["ada@example.edu", "lynn@example.edu", "radia@example.edu"] },
      vault: vault([member("ada@example.edu", 2)]),
    });
    const line = accessSummaryLine(accessSummary(teamAccess(f, roster)));
    expect(line).toEqual({ text: "Fly 3 of 4 · Vaultwarden 1 of 4 have access", complete: false });
  });

  it("is complete when everyone has access", () => {
    expect(accessSummaryLine({ fly: { have: 6, of: 6 }, vault: null })).toEqual({ text: "Fly 6 of 6", complete: true });
  });

  it("is empty when no count is known", () => {
    expect(accessSummaryLine({ fly: null, vault: null })).toBeNull();
  });
});

describe("ownAccess", () => {
  const f = fleet({
    neonOrgId: "org",
    neonProjectIds: ["np-1"],
    neonAccess: { grants: { "np-1": ["ada@example.edu"] } },
    flyOrgSlug: "trails-map",
    fly: { orgSlug: "trails-map", apps: [], memberEmails: ["ada@example.edu"] },
    vault: vault([member("ada@example.edu", 2), member("lynn@example.edu", 1)]),
  });

  it("is null for someone who isn't on the roster", () => {
    expect(ownAccess(f, roster, "stranger@example.edu")).toBeNull();
    expect(ownAccess(f, roster, null)).toBeNull();
  });

  it("reads the viewer's own state, not the team's", () => {
    expect(ownAccess(f, roster, "ada@example.edu")).toEqual({ neon: "ok", fly: "ok", vault: "ok", flyOrg: "trails-map" });
    expect(ownAccess(f, roster, "lynn@example.edu")).toEqual({ neon: "missing", fly: "missing", vault: "unconfirmed", flyOrg: "trails-map" });
    expect(ownAccess(f, roster, "radia@example.edu")!.vault).toBe("missing");
  });

  it("says what Core will do", () => {
    expect(ownAccessLine(ownAccess(f, roster, "lynn@example.edu")!)).toBe(
      "not added in Neon yet, it follows staffing · not in the trails-map Fly org yet, Core will invite you · not confirmed in Vaultwarden yet, Core will confirm you",
    );
    expect(ownAccessLine(ownAccess(f, roster, "ada@example.edu")!)).toBe("Neon access · Fly access · Vaultwarden access");
  });

  it("treats a revoked Vaultwarden member as not in the group", () => {
    const g = fleet({ vault: vault([member("ada@example.edu", -1)]) });
    expect(ownAccess(g, roster, "ada@example.edu")!.vault).toBe("missing");
  });
});
