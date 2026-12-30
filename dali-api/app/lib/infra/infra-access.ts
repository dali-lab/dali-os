// Who on the current roster can reach each provider, from the cached sweeps.
// Client-safe and pure; the Core strip, a member's own line, the project card
// and the MCP tool all read these.

import type { ProjectFleet } from "./dashboard.server";
import type { RosterPerson } from "./vault-scope";

export const flyTeamUrl = (orgSlug: string) => `https://fly.io/dashboard/${encodeURIComponent(orgSlug)}/team`;

export type AccessPerson = { name: string; email: string | null };

const person = (p: RosterPerson): AccessPerson => ({ name: p.name, email: p.email });
const key = (email: string | null) => (email ?? "").trim().toLowerCase();

export type NeonAccess = { provider: "neon"; have: number | null; of: number; missing: AccessPerson[] };
export type FlyAccess = {
  provider: "fly";
  have: number | null;
  of: number;
  missing: AccessPerson[];
  orgSlug: string;
};
export type VaultAccess = {
  provider: "vaultwarden";
  have: number;
  of: number;
  notInGroup: AccessPerson[];
  notConfirmed: AccessPerson[];
  group: { name: string; collections: number; items: number };
};
export type TeamAccess = { neon: NeonAccess | null; fly: FlyAccess | null; vault: VaultAccess | null };

function neonAccess(p: ProjectFleet, roster: RosterPerson[]): NeonAccess | null {
  if (!p.neonOrgId || p.neonProjectIds.length === 0) return null;
  if (!p.neonAccess) return { provider: "neon", have: null, of: roster.length, missing: [] };
  const grants = p.neonProjectIds.map((id) => new Set((p.neonAccess!.grants[id] ?? []).map(key)));
  const granted = (r: RosterPerson) => !!r.email && grants.every((g) => g.has(key(r.email)));
  const missing = roster.filter((r) => !granted(r)).map(person);
  return { provider: "neon", have: roster.length - missing.length, of: roster.length, missing };
}

function flyAccess(p: ProjectFleet, roster: RosterPerson[]): FlyAccess | null {
  if (!p.flyOrgSlug) return null;
  const emails = p.fly?.orgSlug === p.flyOrgSlug ? (p.fly.memberEmails ?? null) : null;
  if (!emails) return { provider: "fly", have: null, of: roster.length, missing: [], orgSlug: p.flyOrgSlug };
  const inOrg = new Set(emails.map(key));
  const missing = roster.filter((r) => !r.email || !inOrg.has(key(r.email))).map(person);
  return { provider: "fly", have: roster.length - missing.length, of: roster.length, missing, orgSlug: p.flyOrgSlug };
}

function vaultAccess(p: ProjectFleet, roster: RosterPerson[]): VaultAccess | null {
  const v = p.vault;
  if (!v) return null;
  const byEmail = new Map(roster.flatMap((r) => (r.email ? [[key(r.email), r] as const] : [])));
  const staffed = v.members.filter((m) => m.staffed);
  const confirmed = staffed.filter((m) => m.status === 2);
  const named = (email: string, fallback: string | null) => ({ name: byEmail.get(email)?.name ?? fallback ?? email, email });
  return {
    provider: "vaultwarden",
    have: confirmed.length,
    of: roster.length,
    notInGroup: [...v.missing.map(person), ...v.noEmail.map(person)],
    notConfirmed: staffed.filter((m) => m.status !== 2).map((m) => named(key(m.email), m.name)),
    group: {
      name: v.group.name,
      collections: v.collections.length,
      items: v.collections.reduce((a, c) => a + c.itemCount, 0),
    },
  };
}

export function teamAccess(p: ProjectFleet, roster: RosterPerson[]): TeamAccess {
  return { neon: neonAccess(p, roster), fly: flyAccess(p, roster), vault: vaultAccess(p, roster) };
}

export type OwnState = "ok" | "missing" | "unconfirmed" | "unknown";
export type OwnAccess = { neon: OwnState | null; fly: OwnState | null; vault: OwnState | null; flyOrg: string | null };

/** The viewer's own state per provider; null for a provider the project doesn't use. */
export function ownAccess(p: ProjectFleet, roster: RosterPerson[], viewerEmail: string | null): OwnAccess | null {
  const me = roster.find((r) => r.email && key(r.email) === key(viewerEmail));
  if (!me) return null;
  const access = teamAccess(p, [me]);
  const state = (a: { have: number | null } | null): OwnState | null => (!a ? null : a.have == null ? "unknown" : a.have === 1 ? "ok" : "missing");
  const mine = p.vault?.members.find((m) => key(m.email) === key(me.email));
  const vault: OwnState | null = !p.vault ? null : mine?.status === 2 ? "ok" : mine && mine.status !== -1 ? "unconfirmed" : "missing";
  return { neon: state(access.neon), fly: state(access.fly), vault, flyOrg: p.flyOrgSlug };
}

export function ownAccessLine(own: OwnAccess): string {
  const parts: string[] = [];
  if (own.neon) parts.push(own.neon === "ok" ? "Neon access" : own.neon === "missing" ? "not added in Neon yet, it follows staffing" : "Neon access isn't known yet");
  if (own.fly) {
    parts.push(
      own.fly === "ok"
        ? "Fly access"
        : own.fly === "missing"
          ? `not in the ${own.flyOrg} Fly org yet, Core will invite you`
          : "Fly access isn't known yet",
    );
  }
  if (own.vault) {
    parts.push(
      own.vault === "ok"
        ? "Vaultwarden access"
        : own.vault === "unconfirmed"
          ? "not confirmed in Vaultwarden yet, Core will confirm you"
          : "not in the Vaultwarden group yet, Core will add you",
    );
  }
  return parts.join(" · ");
}

export type AccessSummary = { fly: { have: number; of: number } | null; vault: { have: number; of: number } | null };

export function accessSummary(a: TeamAccess): AccessSummary {
  return {
    fly: a.fly && a.fly.have != null ? { have: a.fly.have, of: a.fly.of } : null,
    vault: a.vault ? { have: a.vault.have, of: a.vault.of } : null,
  };
}

export function accessSummaryLine(s: AccessSummary): { text: string; complete: boolean } | null {
  const parts: string[] = [];
  if (s.fly) parts.push(`Fly ${s.fly.have} of ${s.fly.of}`);
  if (s.vault) parts.push(`Vaultwarden ${s.vault.have} of ${s.vault.of}`);
  if (parts.length === 0) return null;
  const complete = [s.fly, s.vault].every((x) => !x || x.have === x.of);
  return { text: `${parts.join(" · ")}${s.vault ? " have access" : ""}`, complete };
}
