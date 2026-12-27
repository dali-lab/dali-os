import { utcDayMs } from "~/lib/lab-weeks.shared";

export type DependencyNode = {
  id: string;
  title: string;
  status: string;
  dependsOn: readonly string[];
  archived?: boolean;
};

export type DependencyIndex = ReadonlyMap<string, DependencyNode>;

const CLOSED = new Set(["Done", "Cancelled"]);

export function isOpenStatus(status: string): boolean {
  return !CLOSED.has(status);
}

export function buildDependencyIndex(nodes: Iterable<DependencyNode>): Map<string, DependencyNode> {
  return new Map([...nodes].map((n) => [n.id, n]));
}

export function blockersOf(item: { id: string; dependsOn: readonly string[] }, index: DependencyIndex): DependencyNode[] {
  const seen = new Set<string>();
  const out: DependencyNode[] = [];
  for (const id of item.dependsOn) {
    if (id === item.id || seen.has(id)) continue;
    seen.add(id);
    const node = index.get(id);
    if (node && !node.archived && isOpenStatus(node.status)) out.push(node);
  }
  return out;
}

export function isBlocked(item: { id: string; dependsOn: readonly string[] }, index: DependencyIndex): boolean {
  return blockersOf(item, index).length > 0;
}

export function dependentsOf(id: string, index: DependencyIndex): DependencyNode[] {
  return [...index.values()].filter((n) => !n.archived && n.id !== id && n.dependsOn.includes(id));
}

export function isBlocking(id: string, index: DependencyIndex): boolean {
  const node = index.get(id);
  if (!node || node.archived || !isOpenStatus(node.status)) return false;
  return dependentsOf(id, index).some((n) => isOpenStatus(n.status));
}

export function blockedLabel(blockers: readonly { title: string }[]): string | null {
  const [first, ...rest] = blockers;
  if (!first) return null;
  return rest.length > 0 ? `Blocked by ${first.title} +${rest.length}` : `Blocked by ${first.title}`;
}

export type Span = { startsAt: string | null; endsAt: string | null };

export type ArrowState = "ok" | "conflict";

function dayOf(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : utcDayMs(ms);
}

export function arrowState(blocker: Span, dependent: Span): ArrowState | null {
  const blockerEnd = dayOf(blocker.endsAt);
  const dependentStart = dayOf(dependent.startsAt);
  if (blockerEnd === null || dependentStart === null) return null;
  return dependentStart < blockerEnd ? "conflict" : "ok";
}

export type DependencyConflict = { blockerId: string; startsBeforeBlockerEnds: true };

export function dateConflicts(
  item: { dependsOn: readonly string[] } & Span,
  spans: ReadonlyMap<string, Span>,
): DependencyConflict[] {
  const out: DependencyConflict[] = [];
  for (const blockerId of new Set(item.dependsOn)) {
    const blocker = spans.get(blockerId);
    if (blocker && arrowState(blocker, item) === "conflict") out.push({ blockerId, startsBeforeBlockerEnds: true });
  }
  return out;
}
