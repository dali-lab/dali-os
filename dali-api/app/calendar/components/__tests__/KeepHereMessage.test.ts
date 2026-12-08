import { describe, expect, it } from "vitest";
import { keepHereCopy } from "~/calendar/components/KeepHereMessage";

describe("keepHereCopy", () => {
  it("names the date, notebook and meeting", () => {
    expect(keepHereCopy({ meetingTitle: "Weekly sync", notebookTitle: "Team notes", occurrenceStart: "2026-09-10T15:00:00.000Z" })).toEqual({
      moved: "Moved Sep 10, 2026 to Team notes.",
      title: "Keep future notes from Weekly sync here?",
      body: "People invited to Weekly sync keep access. People who can open Team notes can open the new pages too.",
    });
  });

  it("drops the date and falls back to this meeting when they are unknown", () => {
    expect(keepHereCopy({ meetingTitle: null, notebookTitle: "Team notes", occurrenceStart: null })).toMatchObject({
      moved: "Moved to Team notes.",
      title: "Keep future notes from this meeting here?",
    });
    expect(keepHereCopy({ meetingTitle: "  ", notebookTitle: "N", occurrenceStart: null }).title).toContain("this meeting");
  });

  it("uses no em dashes", () => {
    const copy = keepHereCopy({ meetingTitle: "Sync", notebookTitle: "N", occurrenceStart: "2026-09-10T15:00:00.000Z" });
    expect(Object.values(copy).join(" ")).not.toContain("—");
  });
});
