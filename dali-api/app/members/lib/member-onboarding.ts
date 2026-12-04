export type MemberOnboardingSubject = {
  membershipStatus: string;
  isStaff: boolean;
};

export function memberOnboardingApplies(m: MemberOnboardingSubject): boolean {
  return m.membershipStatus === "Active" && !m.isStaff;
}

export function needsMemberOnboarding(m: MemberOnboardingSubject & { onboardedAt: Date | null }): boolean {
  return m.onboardedAt === null && memberOnboardingApplies(m);
}
