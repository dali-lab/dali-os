import type { ProjectStatus } from "~/projects/lib/project-lifecycle";

export const STATUS_TINT_PCT = { Active: 26, Paused: 26 } as const;

const BASE = "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-3 py-0.5 text-xs font-semibold";

export const PROJECT_STATUS_PILL: Record<ProjectStatus, string> = {
  Active: `${BASE} bg-[color-mix(in_srgb,var(--color-os-green)_26%,var(--color-os-bg))] text-os-fg`,
  Paused: `${BASE} bg-[color-mix(in_srgb,var(--color-os-red)_26%,var(--color-os-bg))] text-os-fg`,
  Archived: `${BASE} bg-[color-mix(in_srgb,var(--color-os-grey)_14%,var(--color-os-bg))] text-os-grey`,
};
