// The console's inputs: the cached fleet, the staffing rosters, the saved Fly
// org tokens and the open pull requests, gathered once so the page, the nav
// count and the sweep all derive Needs you from the same data.

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { buildConsole, type ConsoleInput } from "./console-model";
import { recordNeedsYouCount } from "./needs-count.server";
import { loadFleet } from "./dashboard.server";
import { openPullNumbers, pullUrl } from "./open-prs.server";
import { isOrgManager } from "./vault-scope";

async function lastStaffedTerms(projects: Awaited<ReturnType<typeof loadFleet>>["projects"]): Promise<Record<string, string>> {
  const stale = projects.flatMap((p) =>
    (p.vault?.members ?? []).filter((m) => !m.staffed && !isOrgManager(m)).map((m) => ({ projectId: p.projectId, email: m.email })),
  );
  if (stale.length === 0) return {};
  const term = await currentTerm();
  const rows = await prisma.projectAssignment.findMany({
    where: {
      projectId: { in: [...new Set(stale.map((s) => s.projectId))] },
      user: { daliEmail: { in: [...new Set(stale.map((s) => s.email))], mode: "insensitive" } },
      ...(term ? { termId: { not: term.id } } : {}),
    },
    select: { projectId: true, term: { select: { code: true, sortKey: true } }, user: { select: { daliEmail: true } } },
  });
  const best = new Map<string, { code: string; sortKey: number }>();
  for (const r of rows) {
    const key = `${r.projectId}:${(r.user.daliEmail ?? "").toLowerCase()}`;
    const at = best.get(key);
    if (!at || r.term.sortKey > at.sortKey) best.set(key, r.term);
  }
  return Object.fromEntries([...best].map(([k, t]) => [k, t.code]));
}

export async function loadConsoleInput(now = new Date()): Promise<ConsoleInput & { lastSweep: string | null; prUrls: Record<number, string> }> {
  const [fleet, tokens, openPrs] = await Promise.all([
    loadFleet({ all: true }),
    prisma.infraFlyOrgToken.findMany({ select: { orgSlug: true } }),
    openPullNumbers(),
  ]);
  const lastStaffed = await lastStaffedTerms(fleet.projects);
  const prUrls: Record<number, string> = {};
  for (const n of openPrs ?? []) {
    const url = pullUrl(n);
    if (url) prUrls[n] = url;
  }
  return {
    projects: fleet.projects,
    unlinked: fleet.unlinked,
    unlinkedVaultGroups: fleet.unlinkedVaultGroups,
    knownOrgs: fleet.knownOrgs,
    rosters: fleet.rosters,
    protectedFly: fleet.protectedFly,
    protectedNeon: fleet.protectedNeon,
    orgTokenSlugs: tokens.map((t) => t.orgSlug),
    openPrs,
    lastStaffed,
    now,
    lastSweep: fleet.lastSweep,
    prUrls,
  };
}

export async function refreshNeedsYouCount(now = new Date()): Promise<number> {
  const input = await loadConsoleInput(now);
  const count = buildConsole(input).needs.length;
  await recordNeedsYouCount(count);
  return count;
}
