import { describe, expect, it } from "vitest";
import { closeOutCopy, hiddenStudioSections, offeringStage, resolveStudioSection, setupChecklist, setupItemsLeft, teachingNextAction } from "../studio-model";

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
    expect(offeringStage(base, NOW)).toBe("Registration open");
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

describe("resolveStudioSection", () => {
  it("keeps studio keys and defaults to overview", () => {
    expect(resolveStudioSection("curriculum")).toBe("curriculum");
    expect(resolveStudioSection(null)).toBe("overview");
    expect(resolveStudioSection("nonsense")).toBe("overview");
  });

  it("maps old flat-tab links onto the studio", () => {
    expect(resolveStudioSection("details")).toBe("overview");
    expect(resolveStudioSection("roster")).toBe("attendance");
    expect(resolveStudioSection("journey")).toBe("journey");
    expect(resolveStudioSection("announcements")).toBe("discussion");
    expect(resolveStudioSection("materials")).toBe("curriculum");
    expect(resolveStudioSection("assignments")).toBe("curriculum");
  });
});

describe("workshops", () => {
  it("hide the certificate section and send its old links to the overview", () => {
    expect(hiddenStudioSections({ type: "Workshop", hasJourney: true })).toEqual(["certificate"]);
    expect(hiddenStudioSections({ type: "Miniseries", hasJourney: false })).toEqual(["journey"]);
    expect(resolveStudioSection("certificate", "Workshop")).toBe("overview");
    expect(resolveStudioSection("certificate", "Fellowship")).toBe("certificate");
  });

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
    expect(confirm.description).toContain("runs until May 1, 2026 and hasn't finished yet");
  });
});

describe("setupChecklist", () => {
  const input = {
    sessionCount: 5,
    sessionsSummary: "5 sessions",
    instructorNames: ["Jordan Lee"],
    registrationSummary: "Opens May 18 · closes Jun 1 · 16 seats",
    hasApplicationForm: true,
    requiresReview: true,
    journeyTitle: null,
    journeyModuleCount: null,
    certificateSummary: "Default template · 80% attendance",
  };

  it("counts only required unfinished items toward the publish gate", () => {
    expect(setupItemsLeft(setupChecklist(input))).toBe(0);
    expect(setupItemsLeft(setupChecklist({ ...input, sessionCount: 0, instructorNames: [] }))).toBe(2);
  });

  it("leaves the journey optional and shows it when paired", () => {
    const items = setupChecklist({ ...input, sessionCount: 0, journeyTitle: "Swift Foundations", journeyModuleCount: 7 });
    const journey = items.find((i) => i.key === "journey")!;
    expect(journey).toMatchObject({ done: true, optional: true, detail: "Swift Foundations · 7 modules" });
    expect(setupItemsLeft(items)).toBe(1);
  });

  it("has a certificate item only when the offering gives certificates", () => {
    const keys = (certificateSummary: string | null) => setupChecklist({ ...input, certificateSummary }).map((i) => i.key);
    expect(keys("80% attendance")).toContain("certificate");
    expect(keys(null)).not.toContain("certificate");
  });

  it("requires the application form only for reviewed offerings", () => {
    const missingForm = { ...input, hasApplicationForm: false };
    expect(setupItemsLeft(setupChecklist(missingForm))).toBe(1);
    expect(setupItemsLeft(setupChecklist({ ...missingForm, requiresReview: false }))).toBe(0);
  });
});

describe("teachingNextAction", () => {
  const base = { setupLeft: 0, pendingCount: 0, unmarkedPastSession: null };

  it("walks a draft through setup to ready", () => {
    expect(teachingNextAction({ ...base, stage: "Draft", setupLeft: 2 })).toEqual({ label: "Finish setup · 2 left", section: "overview" });
    expect(teachingNextAction({ ...base, stage: "Draft" })).toEqual({ label: "Ready to publish", section: "overview" });
  });

  it("asks for application review while registration is open", () => {
    expect(teachingNextAction({ ...base, stage: "Registration open", pendingCount: 6 })).toEqual({
      label: "Review 6 applications",
      section: "applications",
      urgent: true,
    });
    expect(teachingNextAction({ ...base, stage: "Registration open" })).toBeNull();
  });

  it("puts attendance before application review while running", () => {
    expect(teachingNextAction({ ...base, stage: "Running", pendingCount: 2, unmarkedPastSession: 3 })).toMatchObject({
      label: "Mark attendance · Session 3",
      section: "attendance",
      urgent: true,
    });
    expect(teachingNextAction({ ...base, stage: "Running", pendingCount: 1 })).toMatchObject({
      label: "Review 1 application",
      section: "applications",
      urgent: false,
    });
    expect(teachingNextAction({ ...base, stage: "Running" })).toBeNull();
  });

  it("asks for close-out when ended, and nothing after", () => {
    expect(teachingNextAction({ ...base, stage: "Ended" })).toEqual({ label: "Close out", section: "closeout" });
    expect(teachingNextAction({ ...base, stage: "Closed out" })).toBeNull();
  });
});
