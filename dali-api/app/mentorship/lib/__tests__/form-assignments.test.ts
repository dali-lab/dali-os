import { describe, expect, it } from "vitest";
import { isFormComplete, pairFormStatuses, type FormAssignment } from "../form-assignments";

const assignment = (id: string, week: number, submittedBy: string[]): FormAssignment => ({
  id,
  week,
  form: { id: `f-${id}`, name: `Form ${id}` },
  submittedBy,
});

describe("pairFormStatuses", () => {
  const all = [assignment("a", 3, ["mentor"]), assignment("b", 3, ["mentor", "mentee"]), assignment("c", 4, [])];

  it("lists only the forms assigned to that week", () => {
    expect(pairFormStatuses(all, 3, "mentor", "mentee").map((s) => s.id)).toEqual(["a", "b"]);
    expect(pairFormStatuses(all, 5, "mentor", "mentee")).toEqual([]);
  });

  it("reads each side's submission from the form's submitters", () => {
    const [a, b] = pairFormStatuses(all, 3, "mentor", "mentee");
    expect(a).toMatchObject({ mentorSubmitted: true, menteeSubmitted: false });
    expect(b).toMatchObject({ mentorSubmitted: true, menteeSubmitted: true });
  });

  it("does not count other pairs' submissions", () => {
    const [a] = pairFormStatuses(all, 3, "someone", "else");
    expect(a).toMatchObject({ mentorSubmitted: false, menteeSubmitted: false });
  });

  it("is complete only when both sides submitted", () => {
    const [a, b] = pairFormStatuses(all, 3, "mentor", "mentee");
    expect(isFormComplete(a)).toBe(false);
    expect(isFormComplete(b)).toBe(true);
  });
});
