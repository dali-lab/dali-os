/**
 * Object literals that happen to use a User relation's name as a plain flag and are not Prisma
 * queries. Keyed by file, then by the property name, with the reason.
 */
export const NOT_A_QUERY: Record<string, Record<string, string>> = {
  "alumni/lib/alumni-game.server.ts": { member: "Flag on the onboarding game's context." },
  "calendar/lib/google-reconcile-plan.ts": { organizer: "Boolean on a reconcile result." },
  "hiring/lib/hiring-events.server.ts": { applicant: "Boolean on a check-in roster row." },
  "projects/progress/state.ts": { owner: "Card field visibility flag." },
  "projects/progress/list/PlanList.tsx": { owner: "Outline column visibility flag." },
};
