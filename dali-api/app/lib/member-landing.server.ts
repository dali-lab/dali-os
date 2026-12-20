import { prisma } from "~/lib/db.server";
import { alumniLandingFor } from "~/alumni/lib/alumni-onboarding.server";
import { needsMemberOnboarding } from "~/members/lib/member-onboarding";
import { getOnboardingFormBinding } from "~/members/lib/onboarding-form.server";

export async function onboardingFormReady(): Promise<boolean> {
  const binding = await getOnboardingFormBinding();
  return Boolean(binding?.published && binding.publicToken);
}

export async function memberLandingFor(
  userId: string,
  next: string | null,
  request: Request,
): Promise<string | null> {
  const member = await prisma.dALIMember.findUnique({
    where: { userId },
    select: {
      onboardedAt: true,
      user: { select: { membershipStatus: true, adminMembership: { select: { isStaff: true } } } },
    },
  });
  if (!member) return null;
  const pending = needsMemberOnboarding({
    onboardedAt: member.onboardedAt,
    membershipStatus: member.user.membershipStatus,
    isStaff: member.user.adminMembership?.isStaff === true,
  });
  if (pending && (await onboardingFormReady())) return "/onboarding";
  return alumniLandingFor(userId, next ?? "/", request);
}
