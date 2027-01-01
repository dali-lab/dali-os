import { describe, expect, it } from "vitest";
import { previewQuestions } from "../form-preview";

describe("previewQuestions", () => {
  const q = (type: string, label: string, data: Record<string, unknown> = {}) => ({ key: label, type, required: false, data: { label, ...data } });

  it("shows the first four real questions, with choices where they are listed", () => {
    expect(
      previewQuestions([
        q("info", "Read me"),
        q("text", "Name"),
        q("radio", "Day", { options: ["Mon", "Tue", "Wed", "Thu"] }),
        q("pageBreak", "Next"),
        q("select", "Size", { options: ["S"] }),
        q("textarea", "Notes"),
        q("text", "Fifth"),
      ]),
    ).toEqual([{ label: "Name" }, { label: "Day", options: ["Mon", "Tue", "Wed"] }, { label: "Size" }, { label: "Notes" }]);
  });

  it("leaves out a question that depends on an earlier answer, and survives missing data", () => {
    expect(previewQuestions([q("text", "Why?", { showIf: { rules: [] } }), q("text", " "), { type: "text" }])).toEqual([]);
    expect(previewQuestions(undefined)).toEqual([]);
  });
});
