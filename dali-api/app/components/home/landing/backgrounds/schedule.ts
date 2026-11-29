/**
 * Which landing background and title Home shows, week by week. Every background stays in the repo;
 * the schedule only decides which one is live.
 *
 * To add next week's background:
 *   1. Put it in backgrounds/<id>/ with a default-exported component and its own CSS
 *      (scope anything that would clash with another background to
 *      `.landing[data-background='<id>']`).
 *   2. Add `<id>` to LANDING_BACKGROUND_IDS and its lazy import in LandingBackground.tsx.
 *   3. Add `{ id, title, from: 'YYYY-MM-DD' }` below. It goes live that day (viewer's time zone)
 *      and stays until a later entry starts.
 *
 * Preview any week, background and title, with `/?background=<id>`.
 */
export const LANDING_BACKGROUND_IDS = ['deep-space', 'library', 'delta', 'demo-expo', 'build', 'bug-hunt', 'technigala', 'winterim'] as const

export type LandingBackgroundId = (typeof LANDING_BACKGROUND_IDS)[number]

export type LandingWeek = { id: LandingBackgroundId; title: string; from: string }

export const LANDING_BACKGROUND_SCHEDULE: readonly LandingWeek[] = [
  { id: 'deep-space', title: 'Lab Kickoff', from: '2026-01-01' },
  { id: 'library', title: 'Research', from: '2026-09-21' },
  { id: 'delta', title: 'Prototyping', from: '2026-09-28' },
  { id: 'demo-expo', title: 'ProdTales', from: '2026-10-05' },
  { id: 'build', title: 'Build', from: '2026-10-12' },
  { id: 'bug-hunt', title: 'Bug Hunt', from: '2026-11-02' },
  { id: 'technigala', title: 'Technigala', from: '2026-11-16' },
  { id: 'winterim', title: 'Winterim', from: '2026-11-28' },
]

export function isLandingBackgroundId(value: unknown): value is LandingBackgroundId {
  return LANDING_BACKGROUND_IDS.includes(value as LandingBackgroundId)
}

/** The week live on `today` (YYYY-MM-DD): the latest entry that has started. */
export function scheduledLandingWeek(today: string): LandingWeek {
  let current = LANDING_BACKGROUND_SCHEDULE[0]
  for (const entry of LANDING_BACKGROUND_SCHEDULE) {
    if (entry.from <= today) current = entry
  }
  return current
}

/** The week Home shows: the `?background=` preview when it names a known background, else the live week. */
export function landingWeek(today: string, preview: unknown): LandingWeek {
  const scheduled = scheduledLandingWeek(today)
  if (!isLandingBackgroundId(preview)) return scheduled
  return LANDING_BACKGROUND_SCHEDULE.find((entry) => entry.id === preview) ?? scheduled
}
