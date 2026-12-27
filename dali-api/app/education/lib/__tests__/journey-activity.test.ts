import { describe, expect, it } from "vitest";
import { moduleCell } from "../journey-activity";

const blank = { done: false, lab: false, quiz: false, labStatus: null };
const both = { hasLab: true, hasQuiz: true };

describe("moduleCell", () => {
  it("is not started without any activity", () => {
    expect(moduleCell(undefined, both)).toEqual({ state: "not-started", detail: "Not started" });
    expect(moduleCell(blank, both)).toEqual({ state: "not-started", detail: "Not started" });
  });

  it("is done when the module is finished, listing what was done in it", () => {
    expect(moduleCell({ done: true, lab: true, quiz: true, labStatus: null }, both)).toEqual({
      state: "done",
      detail: "Finished · Lab done · Quiz passed",
    });
    expect(moduleCell({ ...blank, done: true }, { hasLab: false, hasQuiz: false })).toEqual({
      state: "done",
      detail: "Finished",
    });
  });

  it("is in progress when only the lab or quiz is done", () => {
    expect(moduleCell({ ...blank, quiz: true }, both)).toEqual({ state: "in-progress", detail: "Quiz passed" });
    expect(moduleCell({ ...blank, lab: true }, both)).toEqual({ state: "in-progress", detail: "Lab done" });
  });

  it("names a reviewed lab's status over the plain lab mark", () => {
    expect(moduleCell({ ...blank, lab: true, labStatus: "Submitted" }, both).detail).toBe("Lab waiting for review");
    expect(moduleCell({ ...blank, labStatus: "ChangesRequested" }, both)).toEqual({
      state: "in-progress",
      detail: "Lab needs changes",
    });
    expect(moduleCell({ ...blank, labStatus: "InProgress" }, both).detail).toBe("Lab started");
    expect(moduleCell({ ...blank, done: true, labStatus: "Approved" }, both).detail).toBe("Finished · Lab approved");
  });

  it("ignores marks for activities the module doesn't have", () => {
    expect(moduleCell({ ...blank, lab: true, quiz: true }, { hasLab: false, hasQuiz: false })).toEqual({
      state: "not-started",
      detail: "Not started",
    });
  });
});
