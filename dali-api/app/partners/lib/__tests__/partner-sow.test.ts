import { describe, it, expect } from "vitest";
import { sowStatus, sowMetaLine, SOW_APPROVE_DIALOG } from "../partner-sow";

const none = { approvedAt: null, approvedByName: null, editedSinceApproval: false };
const approved = { approvedAt: "2026-11-05T15:00:00Z", approvedByName: "Pat Example", editedSinceApproval: false };

describe("sowStatus", () => {
  it("has nothing to show for a draft", () => {
    expect(sowStatus("Draft", none)).toBeNull();
  });
  it("asks for approval when shared", () => {
    expect(sowStatus("Shared", none)).toMatchObject({ pill: { label: "Ready for review" }, approveLabel: "Approve" });
  });
  it("shows an approved note and no button once approved", () => {
    expect(sowStatus("Accepted", approved)).toEqual({
      pill: { label: "Approved", tone: "success" },
      approveLabel: null,
      approvedNote: "Approved by Pat Example on Nov 5, 2026",
    });
  });
  it("offers Approve changes after edits", () => {
    expect(sowStatus("Accepted", { ...approved, editedSinceApproval: true })).toMatchObject({
      pill: { label: "Changed since approval" },
      approveLabel: "Approve changes",
    });
  });
  it("drops the name when the approver is unknown", () => {
    expect(sowStatus("Accepted", { ...approved, approvedByName: null })?.approvedNote).toBe("Approved on Nov 5, 2026");
  });
});

describe("sowMetaLine", () => {
  it("falls back to the state when the share event is unknown", () => {
    expect(sowMetaLine("Shared", none, null)).toBe("Ready for review");
  });
  it("is null for a draft", () => {
    expect(sowMetaLine("Draft", none, null)).toBeNull();
  });
});

describe("SOW_APPROVE_DIALOG", () => {
  it("titles by label", () => {
    expect(SOW_APPROVE_DIALOG("Approve").title).toBe("Approve the statement of work?");
    expect(SOW_APPROVE_DIALOG("Approve changes").title).toBe("Approve the changes?");
  });
});
