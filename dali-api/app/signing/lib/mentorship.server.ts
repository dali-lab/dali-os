import { prisma } from "~/lib/db.server";

export async function mentorsOf(menteeUserId: string, termId: string): Promise<string[]> {
  const pairs = await prisma.mentorshipPair.findMany({
    where: { menteeUserId, termId },
    select: { mentorUserId: true },
  });
  return [...new Set(pairs.map((p) => p.mentorUserId))];
}

export async function menteesOf(mentorUserId: string, termId: string): Promise<string[]> {
  const pairs = await prisma.mentorshipPair.findMany({
    where: { mentorUserId, termId },
    select: { menteeUserId: true },
  });
  return [...new Set(pairs.map((p) => p.menteeUserId))];
}

// A mentee can have several mentors but countersigns once, so the first mentor to sign is the counterpart.
export async function firstSignedMentorSignature(
  menteeUserId: string,
  binding: { bindingId: string; versionId: string; termId: string },
) {
  const mentorIds = await mentorsOf(menteeUserId, binding.termId);
  if (mentorIds.length === 0) return null;
  return prisma.signingSignature.findFirst({
    where: {
      bindingId: binding.bindingId,
      roleKey: "member",
      versionId: binding.versionId,
      signerUserId: { in: mentorIds },
    },
    orderBy: { signedAt: "asc" },
    select: { fieldValues: true, signer: { select: { firstName: true, lastName: true } } },
  });
}
