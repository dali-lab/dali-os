import { describe, it, expect } from "vitest";
import { HIRING_STATUS } from "~/hiring/lib/portal-cycle-card";

describe("HIRING_STATUS", () => {
  it("has a label for every tracker status", () => {
    for (const status of ["ApplicationOpen", "Pending", "InvitedToInterview", "InterviewScheduled", "PostInterviewPending", "Accepted", "AcceptedElsewhere", "Waitlisted", "Rejected", "Withdrawn"]) {
      expect(HIRING_STATUS[status]?.label).toBeTruthy();
    }
  });
});
