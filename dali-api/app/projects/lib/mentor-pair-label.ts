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

/** Who mentors this person on this project, or who they mentor. */
export function mentorPairLabel(pairs: readonly BoardMentorPair[], userId: string, projectId: string): string | null {
  const onProject = pairs.filter((p) => p.projectId === projectId);
  const mentors = onProject.filter((p) => p.menteeUserId === userId).map((p) => p.mentorName);
  if (mentors.length > 0) return `Mentored by ${names(mentors)}`;
  const mentees = onProject.filter((p) => p.mentorUserId === userId).map((p) => p.menteeName);
  return mentees.length > 0 ? `Mentoring ${names(mentees)}` : null;
}
