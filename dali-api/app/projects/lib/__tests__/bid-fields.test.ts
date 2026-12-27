import { describe, expect, it } from "vitest";
import { splitBidFields } from "../bid-fields";

const WHY = "What excites you most about this project?";
const FIT = "How do your skills fit?";

describe("splitBidFields", () => {
  it("files the questions the form repeats after each Project Pref under that pref", () => {
    const split = splitBidFields(
      [
        { label: "What do you want to learn this term?", value: "Technical skills" },
        { label: "Project Pref #1", value: "Alpha" },
        { label: WHY, value: "A1" },
        { label: FIT, value: "A2" },
        { label: "Project Pref #2", value: "Beta" },
        { label: WHY, value: "B1" },
        { label: FIT, value: "B2" },
        { label: "Is there anyone you would like to be in a project with?", value: "Ada" },
      ],
      ["Alpha", "Beta"],
    );
    expect(split.general.map((f) => f.value)).toEqual(["Technical skills", "Ada"]);
    expect(split.projects).toEqual([
      { title: "Project Pref #1", rank: 1, projectName: "Alpha", fields: [{ label: WHY, value: "A1" }, { label: FIT, value: "A2" }] },
      { title: "Project Pref #2", rank: 2, projectName: "Beta", fields: [{ label: WHY, value: "B1" }, { label: FIT, value: "B2" }] },
    ]);
  });

  it("leaves a one-off question after the last pref with the general answers", () => {
    const split = splitBidFields(
      [
        { label: "Project Pref #1", value: "Alpha" },
        { label: WHY, value: "A1" },
        { label: "Project Pref #2", value: "Beta" },
        { label: WHY, value: "B1" },
        { label: "Anything else?", value: "No" },
      ],
      ["Alpha", "Beta"],
    );
    expect(split.general).toEqual([{ label: "Anything else?", value: "No" }]);
    expect(split.projects[1].fields).toEqual([{ label: WHY, value: "B1" }]);
  });

  it("groups choice-prefixed labels, lifts the project answer into the heading and drops the optional marker", () => {
    const split = splitBidFields(
      [
        { label: "Why DALI?", value: "Learning" },
        { label: "Choice 1: Project", value: "DALI OS" },
        { label: "Choice 1: Notes (optional)", value: "Excited" },
        { label: "Choice 2: Project", value: "Tuck" },
      ],
      ["DALI OS", "Tuck"],
    );
    expect(split.general).toEqual([{ label: "Why DALI?", value: "Learning" }]);
    expect(split.projects).toEqual([
      { title: "Choice 1", rank: 1, projectName: "DALI OS", fields: [{ label: "Notes", value: "Excited" }] },
      { title: "Choice 2", rank: 2, projectName: "Tuck", fields: [] },
    ]);
  });

  it("groups by the form's ranked choice blocks even when labels carry no prefix", () => {
    const split = splitBidFields(
      [
        { label: "Project", value: "dali os", group: "Choice 1" },
        { label: "Why this one", value: "Fun", group: "Choice 1" },
        { label: "Project", value: "Unknown project", group: "Choice 2" },
      ],
      ["DALI OS"],
    );
    expect(split.projects).toEqual([
      { title: "Choice 1", rank: 1, projectName: "dali os", fields: [{ label: "Why this one", value: "Fun", group: "Choice 1" }] },
      { title: "Choice 2", rank: 2, projectName: null, fields: [{ label: "Project", value: "Unknown project", group: "Choice 2" }] },
    ]);
  });

  it("keeps a bid with no project answers entirely general", () => {
    const fields = [{ label: "Why DALI?", value: "Learning" }];
    expect(splitBidFields(fields, [])).toEqual({ general: fields, projects: [] });
  });
});
