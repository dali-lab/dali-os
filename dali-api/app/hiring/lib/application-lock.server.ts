import { prisma } from "~/lib/db.server";
import { isDomainClosed } from "./domain-windows";

type DomainWindowRow = { domainId: string; closeDate: Date | string | null };
type CycleWindow = { closeDate: Date | string | null };
type SelectedDa = {
  id: string;
  domainId: string;
  submittedAt: Date | string | null;
  closureReason: string | null;
};

export function closedDomainIdSet(
  domains: DomainWindowRow[],
  cycle: CycleWindow,
  now: Date = new Date(),
): Set<string> {
  return new Set(domains.filter((d) => isDomainClosed(d, cycle, now)).map((d) => d.domainId));
}

export function frozenSelection(
  closedDomainIds: Set<string>,
  selectedDas: SelectedDa[],
): { frozenDaIds: Set<string>; generalFrozen: boolean } {
  const frozenDaIds = new Set(
    selectedDas.filter((da) => closedDomainIds.has(da.domainId) || da.closureReason).map((da) => da.id),
  );
  return { frozenDaIds, generalFrozen: selectedDas.some((da) => isSentAndClosed(da, closedDomainIds)) };
}

/** Closed after it was sent, and still wanted: what reviewers read. */
export function isSentAndClosed(da: Omit<SelectedDa, "id">, closedDomainIds: Set<string>): boolean {
  return closedDomainIds.has(da.domainId) && !!da.submittedAt && !da.closureReason;
}

/** Every domain that takes no more changes: its window closed, or the applicant's part of it did. */
export function lockedDomainIdSet(
  closedDomainIds: Set<string>,
  das: { domainId: string; closureReason: string | null }[],
): Set<string> {
  return new Set([...closedDomainIds, ...das.filter((da) => da.closureReason).map((da) => da.domainId)]);
}

export async function closedDomainIdsForCycle(
  applicationCycleId: string,
  cycle: CycleWindow,
  now: Date = new Date(),
): Promise<Set<string>> {
  const domains = await prisma.domainApplicationCycle.findMany({
    where: { applicationCycleId, isReady: true },
    select: { domainId: true, closeDate: true },
  });
  return closedDomainIdSet(domains, cycle, now);
}

/** Per-request lock state for one applicant's application: which ready domains
 * are closed, which of their selected DomainApplications take no more changes,
 * and whether the shared general application is frozen. */
export async function applicationLock(
  applicationCycleId: string,
  cycle: CycleWindow,
  selectedDas: SelectedDa[],
  now: Date = new Date(),
): Promise<{ closedDomainIds: Set<string>; frozenDaIds: Set<string>; generalFrozen: boolean }> {
  const closedDomainIds = await closedDomainIdsForCycle(applicationCycleId, cycle, now);
  return { closedDomainIds, ...frozenSelection(closedDomainIds, selectedDas) };
}
