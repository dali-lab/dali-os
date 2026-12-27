import type { LucideIcon } from "lucide-react";
import type { Crumb } from "~/components/Breadcrumbs";
import type { FeatureFlagKey } from "~/lib/feature-flags";

// A nested area is a hub whose tools are grouped into clusters, each cluster
// carrying its own card grid. Admin has always been shaped this way
// (app/admin/adminNav.tsx); Core now is too (app/core/coreNav.tsx), so the
// types, the trail builder, and the hub card grid live here with one owner
// instead of being copied per area.

export type NavSection = {
  key: string;
  label: string;
  to: string;
  icon: LucideIcon;
  description: string;
  // The hub card only shows while this flag is on for the viewer.
  flag?: FeatureFlagKey;
  // Hidden from non-admins even inside a cluster they can see.
  adminOnly?: boolean;
};

export type NavCluster = {
  key: string;
  label: string;
  description: string;
  icon: LucideIcon;
  // A cluster hub page exists only where it groups more than one section;
  // single-section clusters link straight to their section from the hub.
  hubPath: string | null;
  adminOnly?: boolean;
  sections: NavSection[];
};

/** Where a cluster's own entry points: its hub if it has one, else its lone section. */
export function clusterEntryPath(cluster: NavCluster): string {
  return cluster.hubPath ?? cluster.sections[0]!.to;
}

export function findCluster(
  clusters: readonly NavCluster[],
  key: string,
): NavCluster | undefined {
  return clusters.find((c) => c.key === key);
}

/** A nested area's trail: root / cluster / section. A cluster's own key stops at the cluster, and an unknown key at the root. */
export function clusterTrail(opts: {
  rootLabel: string;
  rootPath: string;
  clusters: readonly NavCluster[];
  active: string;
}): Crumb[] {
  const { rootLabel, rootPath, clusters, active } = opts;
  const root: Crumb = { label: rootLabel, to: rootPath };
  const direct = findCluster(clusters, active);
  const cluster = direct ?? clusters.find((c) => c.sections.some((s) => s.key === active));
  if (!cluster) return [root];
  const section = direct ? undefined : cluster.sections.find((s) => s.key === active);
  return [
    root,
    { label: cluster.label, to: clusterEntryPath(cluster) },
    ...(section ? [{ label: section.label, to: section.to }] : []),
  ];
}
