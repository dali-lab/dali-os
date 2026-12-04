// Plans the Neon access sync: staffed people become Collaborators in the shared
// org and get a grant on each of the project's databases; people who left the
// team lose the grant. Pure, so the rules can be tested without Neon.

export type NeonOrgMemberRow = { email: string; role: string };
export type NeonGrantRow = { id: string; email: string };

export type NeonAccessPlan = {
  invite: string[];
  grant: string[];
  revoke: NeonGrantRow[];
};

const norm = (e: string) => e.trim().toLowerCase();
const PRIVILEGED = new Set(["admin", "owner"]);

export function planNeonAccess(input: {
  staffed: string[];
  formerlyStaffed: string[];
  members: NeonOrgMemberRow[];
  invited: string[];
  grants: NeonGrantRow[];
}): NeonAccessPlan {
  const staffed = new Set(input.staffed.map(norm).filter(Boolean));
  const known = new Set([...input.members.map((m) => norm(m.email)), ...input.invited.map(norm)]);
  const granted = new Set(input.grants.map((g) => norm(g.email)));
  const former = new Set(input.formerlyStaffed.map(norm));
  const privileged = new Set(input.members.filter((m) => PRIVILEGED.has(m.role.toLowerCase())).map((m) => norm(m.email)));
  return {
    invite: [...staffed].filter((e) => !known.has(e)),
    grant: [...staffed].filter((e) => !granted.has(e)),
    revoke: input.grants.filter((g) => {
      const e = norm(g.email);
      return former.has(e) && !staffed.has(e) && !privileged.has(e);
    }),
  };
}

export const NEON_ACCESS_BATCH = 20;
