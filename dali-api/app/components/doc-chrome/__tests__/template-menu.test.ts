import { describe, it, expect } from "vitest";
import { labMeetingNoteDefaultOptions } from "../template-menu";

describe("labMeetingNoteDefaultOptions", () => {
  it("offers project and other notebooks, not meeting types", () => {
    expect(labMeetingNoteDefaultOptions(null)).toEqual([
      { value: "none", label: "No default" },
      { value: "Team", label: "Project notebooks" },
      { value: "Other", label: "Other notebooks" },
    ]);
  });

  it.each(["Team", "Other"] as const)("doesn't offer Partner when the page holds %s", (current) => {
    expect(labMeetingNoteDefaultOptions(current).map((o) => o.value)).not.toContain("Partner");
  });

  it("shows a retired Partner option only while the page still holds it", () => {
    expect(labMeetingNoteDefaultOptions("Partner").at(-1)).toEqual({
      value: "Partner",
      label: "Partner meetings (retired)",
    });
  });
});
