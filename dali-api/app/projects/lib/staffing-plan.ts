import { PROJECT_FUNDING_TYPE_LABELS, type ProjectFundingType } from "~/lib/chart-string";

export type StaffingPlanSpot = { domainId: string; name: string; slots: number };

export type StaffingPlan = {
  spots: StaffingPlanSpot[];
  total: number;
  pi: string | null;
  funding: { type: ProjectFundingType | null; feeCents: number | null } | null;
  note: string | null;
};

type Deal = {
  resultingProjectId: string | null;
  continuesProjectId: string | null;
  fundingType: ProjectFundingType | null;
  feeCents: number | null;
};

/** What Planning set for each project in one term. A project with nothing planned is left out. */
export function buildStaffingPlans(args: {
  projectIds: string[];
  roleRequests: { projectId: string; domainId: string; slots: number }[];
  domainNames: Map<string, string>;
  pis: { projectId: string; name: string | null }[];
  /** Newest first; a project takes the first deal that names it. */
  deals: Deal[];
  notes: { projectId: string | null; body: string }[];
}): Record<string, StaffingPlan> {
  const out: Record<string, StaffingPlan> = {};
  for (const projectId of args.projectIds) {
    const slotsByDomain = new Map<string, number>();
    for (const r of args.roleRequests) {
      if (r.projectId !== projectId || r.slots <= 0 || !args.domainNames.has(r.domainId)) continue;
      slotsByDomain.set(r.domainId, (slotsByDomain.get(r.domainId) ?? 0) + r.slots);
    }
    const spots = [...slotsByDomain]
      .map(([domainId, slots]) => ({ domainId, name: args.domainNames.get(domainId)!, slots }))
      .sort((a, b) => b.slots - a.slots || a.name.localeCompare(b.name));
    const pi = args.pis.find((p) => p.projectId === projectId)?.name ?? null;
    const deal = args.deals.find(
      (d) => d.resultingProjectId === projectId || d.continuesProjectId === projectId,
    );
    const funding =
      deal && (deal.fundingType || deal.feeCents != null)
        ? { type: deal.fundingType, feeCents: deal.feeCents }
        : null;
    const note = args.notes.find((n) => n.projectId === projectId)?.body.trim() || null;
    if (spots.length === 0 && !pi && !funding && !note) continue;
    out[projectId] = { spots, total: spots.reduce((n, s) => n + s.slots, 0), pi, funding, note };
  }
  return out;
}

/** People placed on a project per domain, each person once per domain. */
export function countAssignedByDomain(
  assignments: { userId: string; projectId: string; domainId: string }[],
  projectId: string,
): Map<string, number> {
  const seen = new Set<string>();
  const out = new Map<string, number>();
  for (const a of assignments) {
    const key = `${a.userId}\u0000${a.domainId}`;
    if (a.projectId !== projectId || seen.has(key)) continue;
    seen.add(key);
    out.set(a.domainId, (out.get(a.domainId) ?? 0) + 1);
  }
  return out;
}

export function fundingLabel(funding: NonNullable<StaffingPlan["funding"]>): string {
  const type = funding.type ? PROJECT_FUNDING_TYPE_LABELS[funding.type] : null;
  const fee =
    funding.feeCents != null
      ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(
          funding.feeCents / 100,
        )
      : null;
  return [type, fee].filter(Boolean).join(" · ");
}
