import { describe, expect, it } from "vitest";
import { groupBidFields } from "../bid-fields";

describe("groupBidFields", () => {
  it("groups the answers of one choice and drops the choice prefix and optional marker", () => {
    expect(
      groupBidFields([
        { label: "Choice 1: Project", value: "DALI OS" },
        { label: "Choice 1: Notes (optional)", value: "Excited" },
        { label: "Choice 2: Project", value: "Tuck" },
      ]),
    ).toEqual([
      { title: "Choice 1", fields: [{ label: "Project", value: "DALI OS" }, { label: "Notes", value: "Excited" }] },
      { title: "Choice 2", fields: [{ label: "Project", value: "Tuck" }] },
    ]);
  });

  it("keeps other answers as loose entries in order", () => {
    expect(groupBidFields([{ label: "Why DALI?", value: "Learning" }, { label: "Choice 1: Project", value: "A" }])).toEqual([
      { title: null, fields: [{ label: "Why DALI?", value: "Learning" }] },
      { title: "Choice 1", fields: [{ label: "Project", value: "A" }] },
    ]);
  });

  it("groups by the form's ranked choice blocks when present, even when labels carry no choice prefix", () => {
    expect(
      groupBidFields([
        { label: "Why DALI?", value: "Learning" },
        { label: "Project", value: "DALI OS", group: "Choice 1" },
        { label: "Why this one", value: "Fun", group: "Choice 1" },
        { label: "Project", value: "Tuck", group: "Choice 2" },
      ]),
    ).toEqual([
      { title: null, fields: [{ label: "Why DALI?", value: "Learning" }] },
      {
        title: "Choice 1",
        fields: [
          { label: "Project", value: "DALI OS", group: "Choice 1" },
          { label: "Why this one", value: "Fun", group: "Choice 1" },
        ],
      },
      { title: "Choice 2", fields: [{ label: "Project", value: "Tuck", group: "Choice 2" }] },
    ]);
  });
});
