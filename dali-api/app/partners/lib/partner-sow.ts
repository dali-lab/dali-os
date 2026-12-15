export type SowState = "Draft" | "Shared" | "Accepted";

export type SowApprovalInfo = {
  approvedAt: string | null;
  approvedByName: string | null;
  editedSinceApproval: boolean;
};

export type SowStatus = {
  pill: { label: string; tone: "accent" | "success" | "warning" };
  approveLabel: "Approve" | "Approve changes" | null;
  approvedNote: string | null;
};

const dateLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

export function approvedByLine(approval: SowApprovalInfo): string | null {
  if (!approval.approvedAt) return null;
  const when = dateLabel(approval.approvedAt);
  return approval.approvedByName ? `Approved by ${approval.approvedByName} on ${when}` : `Approved on ${when}`;
}

export function sowStatus(state: SowState, approval: SowApprovalInfo): SowStatus | null {
  if (state === "Draft") return null;
  if (state === "Shared") {
    return { pill: { label: "Ready for review", tone: "accent" }, approveLabel: "Approve", approvedNote: null };
  }
  if (approval.editedSinceApproval) {
    return {
      pill: { label: "Changed since approval", tone: "warning" },
      approveLabel: "Approve changes",
      approvedNote: approvedByLine(approval),
    };
  }
  return { pill: { label: "Approved", tone: "success" }, approveLabel: null, approvedNote: approvedByLine(approval) };
}

export function sowMetaLine(
  state: SowState,
  approval: SowApprovalInfo,
  shared: { sharedAt: string; sharedByName: string | null } | null,
): string | null {
  const status = sowStatus(state, approval);
  if (!status) return null;
  if (state === "Shared") {
    if (!shared) return status.pill.label;
    const by = shared.sharedByName ? ` by ${shared.sharedByName}` : "";
    return `${status.pill.label} · Shared ${dateLabel(shared.sharedAt)}${by}`;
  }
  if (approval.editedSinceApproval) {
    return [status.pill.label, status.approvedNote].filter(Boolean).join(" · ");
  }
  return status.approvedNote ?? status.pill.label;
}

export const SOW_APPROVE_DIALOG = (approveLabel: "Approve" | "Approve changes") => ({
  title: approveLabel === "Approve changes" ? "Approve the changes?" : "Approve the statement of work?",
  paragraphs: [
    "The DALI team gets an email saying this version works for you, and uses it to prepare the contract.",
    "Both teams can keep editing. If anything changes, the statement of work asks for approval again.",
  ],
});

export const SOW_APPROVE_TOOLTIP = "Tells the DALI team this version works for you. Both teams can still edit it.";
