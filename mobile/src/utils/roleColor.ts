import type { Theme } from '../theme';

const ROLE_COLORS = ['active', 'queued', 'waiting', 'blue', 'done', 'stopped'] as const;

/** A role's color is its place in the member's role list, so it stays put across the Time tab. */
export function roleColor(colors: Theme['colors'], roleRefIds: string[], roleRefId: string | null): string {
  const i = roleRefId ? roleRefIds.indexOf(roleRefId) : -1;
  return i === -1 ? colors.unset : colors[ROLE_COLORS[i % ROLE_COLORS.length]];
}
