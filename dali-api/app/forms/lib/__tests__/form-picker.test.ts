import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { matchesQuery } from "~/components/ui/floating/search";
import { formPickerDetail, formPickerOptions } from "../form-picker";
import { bindableForm } from "./bindable-form-fixture";

const form = (over: Parameters<typeof bindableForm>[0] | object = {}) =>
  bindableForm({ id: "f1", name: "3D Modeling Challenge", usedBy: [], ...over });

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-29T17:00:00Z") }));
afterEach(() => vi.useRealTimers());

describe("formPickerDetail", () => {
  it("names the feature using the form, and counts the rest", () => {
    expect(formPickerDetail(form({ usedBy: ["Fall 2026 Hiring"] }))).toBe("Used by Fall 2026 Hiring");
    expect(formPickerDetail(form({ usedBy: ["A", "B", "C"], published: false }))).toBe("Used by A and 2 more · Unpublished");
  });

  it("prefers a current use over an ended one", () => {
    expect(formPickerDetail(form({ usedBy: ["Fall 2026 Hiring"], lastUsedBy: ["Spring 2026 Hiring"] }))).toBe("Used by Fall 2026 Hiring");
    expect(formPickerDetail(form({ lastUsedBy: ["Spring 2026 Hiring"] }))).toBe("Last used by Spring 2026 Hiring");
  });

  it("tells unused copies apart by questions and date", () => {
    expect(formPickerDetail(form({ published: false, questionCount: 3 }))).toBe("Not used · Unpublished · 3 questions · Apr 30");
    expect(formPickerDetail(form({ questionCount: 1, createdAt: "2025-04-30T12:00:00Z" }))).toBe("Not used · 1 question · Apr 30, 2025");
  });
});

describe("formPickerOptions", () => {
  it("lets a search find every feature using the form, not only the one shown", () => {
    const [option] = formPickerOptions([form({ usedBy: ["Fall 2026 Hiring", "27W Project Bids"], lastUsedBy: ["Spring 2026 Hiring"] })]);
    expect(option.description).not.toContain("27W");
    expect(matchesQuery(option, "27w project")).toBe(true);
    expect(matchesQuery(option, "spring 2026")).toBe(true);
    expect(matchesQuery(option, "winter")).toBe(false);
  });
});
