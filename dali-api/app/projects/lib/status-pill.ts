import type { ProjectStatus } from "~/projects/lib/project-lifecycle";

export const STATUS_TINT_PCT = { Active: 26, Paused: 26 } as const;

const BASE = "inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs font-semibold";

export const PROJECT_STATUS_PILL: Record<ProjectStatus, string> = {
  Active: `${BASE} border-os-green/40 bg-[color-mix(in_srgb,var(--color-os-green)_26%,var(--color-os-bg))] text-os-fg`,
  Paused: `${BASE} border-os-red/40 bg-[color-mix(in_srgb,var(--color-os-red)_26%,var(--color-os-bg))] text-os-fg`,
  Archived: `${BASE} border-os-grey/35 bg-os-bg/85 text-os-grey`,
};
