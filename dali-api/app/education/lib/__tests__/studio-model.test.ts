import { describe, expect, it } from "vitest";
import {
  closeOutCopy,
  courseSearch,
  courseStatusWord,
  offeringStage,
  resolveCourseTab,
  setupChecklist,
  setupItemsLeft,
  teachingNextAction,
} from "../studio-model";

const NOW = new Date("2026-05-06T12:00:00Z");

describe("offeringStage", () => {
  const base = {
    status: "Published",
    closedOutAt: null,
    registrationClosesAt: "2026-05-15T00:00:00Z",
    endsAt: "2026-06-24T00:00:00Z",
  };

  it("walks the lifecycle from draft to closed out", () => {
    expect(offeringStage({ ...base, status: "Draft" }, NOW)).toBe("Draft");
    expect(offeringStage(base, NOW)).toBe("Open for sign-up");
    expect(offeringStage({ ...base, registrationClosesAt: "2026-05-01T00:00:00Z" }, NOW)).toBe("Running");
    expect(offeringStage({ ...base, registrationClosesAt: "2026-04-01T00:00:00Z", endsAt: "2026-05-01T00:00:00Z" }, NOW)).toBe("Ended");
    expect(offeringStage({ ...base, closedOutAt: "2026-05-02T00:00:00Z" }, NOW)).toBe("Closed out");
  });

  it("treats an archived or unpublished offering as draft until closed out", () => {
    expect(offeringStage({ ...base, status: "Archived" }, NOW)).toBe("Draft");
  });

  it("stays running when no end date is known", () => {
    expect(offeringStage({ ...base, registrationClosesAt: "2026-05-01T00:00:00Z", endsAt: null }, NOW)).toBe("Running");
  });
});

describe("courseStatusWord", () => {
  const o = { status: "Published", closedOutAt: null, registrationClosesAt: "2026-05-15T00:00:00Z", endsAt: null };
  it("says a published course isn't open until its opening day", () => {
    expect(courseStatusWord({ ...o, registrationOpensAt: "2026-05-10T00:00:00Z" }, NOW)).toBe("Not open");
    expect(courseStatusWord({ ...o, registrationOpensAt: "2026-05-01T00:00:00Z" }, NOW)).toBe("Open for sign-up");
  });
});

describe("courseStatusWord for an archived course", () => {
  const o = { status: "Archived", closedOutAt: null, registrationClosesAt: "2026-05-15T00:00:00Z", endsAt: null };
  it("says Archived, not Draft, until it is closed out", () => {
    expect(courseStatusWord(o, NOW)).toBe("Archived");
    expect(courseStatusWord({ ...o, closedOutAt: "2026-05-02T00:00:00Z" }, NOW)).toBe("Closed out");
  });
});

describe("resolveCourseTab", () => {
  it("keeps its own tabs and falls back to Overview", () => {
    expect(resolveCourseTab("curriculum")).toBe("curriculum");
    expect(resolveCourseTab(null)).toBe("overview");
    expect(resolveCourseTab("nonsense")).toBe("overview");
    expect(resolveCourseTab("constructor")).toBe("overview");
  });

  it("gives a student only the first four", () => {
    expect(resolveCourseTab("people", "student")).toBe("people");
    expect(resolveCourseTab("timeline", "student")).toBe("sessions");
    for (const tab of ["curriculum", "applications", "wrap-up", "settings", "roster-export"]) {
      expect(resolveCourseTab(tab, "student")).toBe("overview");
    }
  });
});

describe("courseSearch", () => {
  it.each([
    ["", ""],
    ["?tab=details", ""],
    ["?tab=timeline", "?tab=sessions"],
    ["?tab=attendance&session=s1", "?tab=sessions&session=s1&view=attendance"],
    ["?tab=waitlist", "?tab=applications&status=Waitlisted"],
    ["?tab=closeout", "?tab=wrap-up"],
    ["?tab=registration", "?tab=settings"],
    ["?as=student&tab=people", "?as=student&tab=people"],
  ])("turns an old %s into %s", (old, next) => {
    expect(courseSearch(old)).toBe(next);
  });
});

describe("workshops", () => {
  it("never mention certificates in close-out copy", () => {
    for (const hasEnded of [true, false]) {
      const copy = (type: "Workshop" | "Miniseries") => JSON.stringify(closeOutCopy({ type, hasEnded, runsUntil: "May 1, 2026" }));
      expect(copy("Workshop")).not.toMatch(/certificate/i);
      expect(copy("Miniseries")).toMatch(/certificate/i);
    }
  });

  it("warn when closing out before the end", () => {
    const { confirm } = closeOutCopy({ type: "Workshop", hasEnded: false, runsUntil: "May 1, 2026" });
    expect(confirm.confirmLabel).toBe("Close out anyway");
    expect(confirm.description).toContain("This workshop runs until May 1, 2026.");
  });
});

describe("setupChecklist", () => {
  const input = {
    hasDescription: true,
    sessionsSummary: "5 sessions, Jan 8 to Feb 5",
    hasInstructors: true,
    questionCount: 4,
    requiresReview: true,
    signUpCloses: "Fri, Jan 8, 11:59 PM ET",
  };

  it("counts only required unfinished items toward opening sign-up", () => {
    expect(setupItemsLeft(setupChecklist(input))).toBe(0);
    expect(setupItemsLeft(setupChecklist({ ...input, sessionsSummary: null, hasInstructors: false }))).toBe(2);
    expect(setupItemsLeft(setupChecklist({ ...input, hasDescription: false, signUpCloses: null }))).toBe(0);
  });

  it("asks for an instructor only while there is none", () => {
    const keys = (hasInstructors: boolean) => setupChecklist({ ...input, hasInstructors }).map((i) => i.key);
    expect(keys(true)).not.toContain("instructors");
    expect(keys(false)).toContain("instructors");
  });

  it("requires the application form only when an instructor reviews each one", () => {
    const missingForm = { ...input, questionCount: null };
    expect(setupItemsLeft(setupChecklist(missingForm))).toBe(1);
    expect(setupItemsLeft(setupChecklist({ ...missingForm, requiresReview: false }))).toBe(0);
  });
});

describe("teachingNextAction", () => {
  const base = { setupLeft: 0, pendingCount: 0, unmarkedPastSession: null };
  const review = { label: "Review 6 applications", search: "?tab=applications" };

  it("walks a draft through setup to ready", () => {
    expect(teachingNextAction({ ...base, stage: "Draft", setupLeft: 2 })).toEqual({ label: "Finish setup, 2 left", search: "" });
    expect(teachingNextAction({ ...base, stage: "Draft" })).toEqual({ label: "Ready to open sign-up", search: "" });
  });

  it("asks for application review while sign-up is open", () => {
    expect(teachingNextAction({ ...base, stage: "Open for sign-up", pendingCount: 6 })).toEqual(review);
    expect(teachingNextAction({ ...base, stage: "Open for sign-up" })).toBeNull();
  });

  it("puts attendance, for the exact session, before application review while running", () => {
    expect(teachingNextAction({ ...base, stage: "Running", pendingCount: 6, unmarkedPastSession: { id: "s3", sequence: 3 } })).toEqual({
      label: "Mark attendance, Session 3",
      search: "?tab=sessions&view=attendance&session=s3",
    });
    expect(teachingNextAction({ ...base, stage: "Running", pendingCount: 6 })).toEqual(review);
    expect(teachingNextAction({ ...base, stage: "Running" })).toBeNull();
  });

  it("asks for close-out when ended, and nothing after", () => {
    expect(teachingNextAction({ ...base, stage: "Ended" })).toEqual({ label: "Close out", search: "?tab=wrap-up" });
    expect(teachingNextAction({ ...base, stage: "Closed out" })).toBeNull();
  });
});
