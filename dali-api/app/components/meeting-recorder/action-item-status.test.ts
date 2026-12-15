import { describe, expect, it } from "vitest";
import { composerNeedsDate, composerStatus } from "./action-item-status";

describe("composerStatus", () => {
  it("starts undated drafts in Backlog, the one column that allows them", () => {
    expect(composerStatus(null, "")).toBe("Backlog");
  });

  it("moves to To do once dated", () => {
    expect(composerStatus(null, "2026-11-07")).toBe("Todo");
  });

  it("keeps a status the author picked, dated or not", () => {
    expect(composerStatus("InProgress", "")).toBe("InProgress");
    expect(composerStatus("Backlog", "2026-11-07")).toBe("Backlog");
  });
});

describe("composerNeedsDate", () => {
  it("is only true outside Backlog with no date", () => {
    expect(composerNeedsDate("Todo", "")).toBe(true);
    expect(composerNeedsDate("Backlog", "")).toBe(false);
    expect(composerNeedsDate("Todo", "2026-11-07")).toBe(false);
  });
});
