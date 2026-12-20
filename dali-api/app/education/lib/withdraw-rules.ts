export const DROP_AFTER_START_MESSAGE = "Contact the instructor to drop this course.";

export function firstSessionStart(sessions: { datetime: string | Date }[]): Date | null {
  let first: Date | null = null;
  for (const s of sessions) {
    const at = new Date(s.datetime);
    if (!first || at < first) first = at;
  }
  return first;
}

export function enrolledDropLocked(firstStart: Date | null, now: Date = new Date()): boolean {
  return firstStart !== null && firstStart <= now;
}

export function waitlistAutoPromotes(registrationClosesAt: Date, now: Date = new Date()): boolean {
  return now < registrationClosesAt;
}
