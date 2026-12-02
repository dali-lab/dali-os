// A project's view of the shared Vaultwarden org: its group, each member's
// state, and how the group compares with the project's current staffing.
// Client-safe (no server imports).

import type { VaultCollection, VaultGroup, VaultInventory, VaultMember } from "./types";

export const VAULT_ORG_SNAPSHOT = "vaultwarden-org";

/** Config picker value meaning "make a new Vaultwarden group for this project". */
export const NEW_VAULT_GROUP = "__new__";

export function vaultGroupExternalId(projectId: string): string {
  return `dali-project:${projectId}`;
}

export type RosterPerson = { userId: string; name: string; email: string | null };

export type VaultMemberRow = VaultMember & {
  /** On the project's staffing roster this term. */
  staffed: boolean;
};

export type ProjectVault = {
  group: Pick<VaultGroup, "id" | "name" | "externalId">;
  members: VaultMemberRow[];
  collections: VaultCollection[];
  /** Staffed people with an email who aren't in the group yet. */
  missing: RosterPerson[];
  /** Staffed people with no DALI email, who can't be synced. */
  noEmail: RosterPerson[];
  /** Accepted invites waiting for a human to confirm in the web vault. */
  awaitingConfirm: number;
  /** Set when the viewer gets counts only; members, missing and noEmail are then empty. */
  hidden?: { members: number; notStaffed: number; missing: number; noEmail: number };
};

export function projectVault(
  inv: VaultInventory | null,
  groupId: string | null,
  roster: RosterPerson[],
): ProjectVault | null {
  const group = groupId ? inv?.groups.find((g) => g.id === groupId) : undefined;
  if (!inv || !group) return null;
  const byId = new Map(inv.members.map((m) => [m.id, m]));
  const rosterEmails = new Set(roster.flatMap((p) => (p.email ? [p.email.toLowerCase()] : [])));
  const members = group.memberIds
    .map((id) => byId.get(id))
    .filter((m): m is VaultMember => !!m)
    .map((m) => ({ ...m, staffed: rosterEmails.has(m.email) }))
    .sort((a, b) => Number(a.staffed) - Number(b.staffed) || a.email.localeCompare(b.email));
  const inGroup = new Set(members.map((m) => m.email));
  const cols = new Map(inv.collections.map((c) => [c.id, c]));
  return {
    group: { id: group.id, name: group.name, externalId: group.externalId },
    members,
    collections: group.collectionIds.flatMap((id) => (cols.has(id) ? [cols.get(id)!] : [])),
    missing: roster.filter((p) => p.email && !inGroup.has(p.email.toLowerCase())),
    noEmail: roster.filter((p) => !p.email),
    awaitingConfirm: members.filter((m) => m.status === 1).length,
  };
}

export function syncedEmails(
  vault: ProjectVault,
  opts: { remove?: string[]; addMissing?: boolean } = {},
): string[] {
  const drop = new Set((opts.remove ?? []).map((e) => e.toLowerCase()));
  const added = opts.addMissing === false ? [] : vault.missing.map((p) => p.email!.toLowerCase());
  return [...new Set([...vault.members.map((m) => m.email), ...added])].filter((e) => !drop.has(e));
}

export type VaultGroupOption = { id: string; name: string; linkedProjectId: string | null };

export function vaultGroupOptions(
  inv: VaultInventory | null,
  linked: { projectId: string; vaultwardenGroupId: string | null }[] = [],
): VaultGroupOption[] {
  const owner = new Map(linked.flatMap((p) => (p.vaultwardenGroupId ? [[p.vaultwardenGroupId, p.projectId] as const] : [])));
  return (inv?.groups ?? []).map((g) => ({ id: g.id, name: g.name, linkedProjectId: owner.get(g.id) ?? null }));
}

export function pickableVaultGroups(groups: VaultGroupOption[], currentGroupId: string | null): VaultGroupOption[] {
  return groups.filter((g) => !g.linkedProjectId || g.id === currentGroupId);
}

export function vaultForViewer(vault: ProjectVault | null, full: boolean): ProjectVault | null {
  if (!vault || full) return vault;
  return {
    ...vault,
    members: [],
    missing: [],
    noEmail: [],
    hidden: {
      members: vault.members.length,
      notStaffed: vault.members.filter((m) => !m.staffed).length,
      missing: vault.missing.length,
      noEmail: vault.noEmail.length,
    },
  };
}

export function isOrgManager(member: Pick<VaultMember, "type">): boolean {
  return member.type === 0 || member.type === 1;
}

export function collectionLabel(c: Pick<VaultCollection, "id" | "externalId">): string {
  return c.externalId || `Collection ${c.id.slice(0, 8)}`;
}

export const VAULT_STATUS_LABEL: Record<number, string> = {
  [-1]: "revoked",
  0: "invited",
  1: "needs confirm",
  2: "confirmed",
};
