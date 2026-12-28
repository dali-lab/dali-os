export type FormAssignment = {
  id: string;
  week: number;
  form: { id: string; name: string };
  // User ids that have submitted this form since the week began.
  submittedBy: string[];
};

export type PairFormStatus = {
  id: string;
  name: string;
  mentorSubmitted: boolean;
  menteeSubmitted: boolean;
};

export function pairFormStatuses(
  assignments: FormAssignment[],
  week: number,
  mentorId: string,
  menteeId: string,
): PairFormStatus[] {
  return assignments
    .filter((a) => a.week === week)
    .map((a) => ({
      id: a.id,
      name: a.form.name,
      mentorSubmitted: a.submittedBy.includes(mentorId),
      menteeSubmitted: a.submittedBy.includes(menteeId),
    }));
}

export const isFormComplete = (s: PairFormStatus) => s.mentorSubmitted && s.menteeSubmitted;
