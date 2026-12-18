export type BoardMentorPair = {
  projectId: string;
  mentorUserId: string;
  menteeUserId: string;
  mentorName: string;
  menteeName: string;
};

function names(list: string[]): string {
  const unique = [...new Set(list)];
  return unique.length <= 2 ? unique.join(", ") : `${unique.slice(0, 2).join(", ")} +${unique.length - 2}`;
}

export function mentorPairLabel(
  pairs: readonly BoardMentorPair[],
  userId: string,
  projectId: string,
): string | null {
  const onProject = pairs.filter((p) => p.projectId === projectId);
  const asMentee = onProject.filter((p) => p.menteeUserId === userId);
  if (asMentee.length > 0) return `Mentored by ${names(asMentee.map((p) => p.mentorName))}`;
  const asMentor = onProject.filter((p) => p.mentorUserId === userId);
  if (asMentor.length > 0) return `Mentoring ${names(asMentor.map((p) => p.menteeName))}`;
  return null;
}
