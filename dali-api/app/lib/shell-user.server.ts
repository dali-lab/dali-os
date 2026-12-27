// The user row the app shell needs on every navigation: sidebar avatar, the
// display timezone, whether a Google calendar is linked (tour step), and the
// onboarding/tour flags. The Home loader needs the timezone from this same row.
//
// Both loaders run concurrently for one navigation, so this is memoized on the
// Request — whichever loader reaches it first issues the single query and the
// other awaits it, turning what used to be two separate lookups (one of them a
// serial hop before Home's parallel block) into one shared read.

import { prisma } from "~/lib/db.server";
import { cachedForRequest } from "~/lib/request-cache";

const SHELL_USER_SELECT = {
  photoUrl: true,
  membershipStatus: true,
  timeZone: true,
  birthday: true,
  desktopHintDismissedAt: true,
  alumniOnboardedAt: true,
  alumniOnboardingStep: true,
  calendarLinks: {
    where: { provider: "Google", enabled: true },
    select: { id: true },
    take: 1,
  },
  daliMember: { select: { onboardedAt: true, tourCompletedAt: true } },
  pixelAvatar: { select: { userId: true } },
} as const;

export type ShellUser = {
  photoUrl: string | null;
  membershipStatus: string | null;
  timeZone: string | null;
  birthday: Date | null;
  desktopHintDismissedAt: Date | null;
  alumniOnboardedAt: Date | null;
  alumniOnboardingStep: string | null;
  calendarLinks: { id: string }[];
  daliMember: { onboardedAt: Date | null; tourCompletedAt: Date | null } | null;
  pixelAvatar: { userId: string } | null;
};

export function loadShellUser(
  userId: string,
  request: Request,
): Promise<ShellUser | null> {
  return cachedForRequest(request, `shellUser:${userId}`, () =>
    prisma.user.findUnique({ where: { id: userId }, select: SHELL_USER_SELECT }),
  );
}
