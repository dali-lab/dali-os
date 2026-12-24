import type { StatusMeaning } from "~/lib/status-meaning";

// Per-domain hiring status as the applicant reads it on /portal and
// /portal/applications: a short label and a dot tone.
export const HIRING_STATUS: Record<string, { label: string; dot: StatusMeaning }> = {
  ApplicationOpen: { label: "Not submitted", dot: "unset" },
  Pending: { label: "Under review", dot: "waiting" },
  InvitedToInterview: { label: "Interview invite", dot: "queued" },
  InterviewScheduled: { label: "Interview scheduled", dot: "queued" },
  PostInterviewPending: { label: "Decision pending", dot: "waiting" },
  Accepted: { label: "Accepted", dot: "done" },
  AcceptedElsewhere: { label: "Placed elsewhere", dot: "unset" },
  Waitlisted: { label: "Waitlisted", dot: "waiting" },
  Rejected: { label: "Not accepted", dot: "stopped" },
  Withdrawn: { label: "Withdrawn", dot: "unset" },
};

const DECIDED = new Set(["Accepted", "AcceptedElsewhere", "Waitlisted", "Rejected", "Withdrawn"]);

export type PortalCycleCardInput = {
  open: boolean;
  closesOn: string | null;
  applicationStatus: string | null;
  domains: { name: string; status: string }[];
  applyHref: string;
  trackHref: string;
};

export type PortalCycleCard = {
  meta: string;
  action: { label: string; href: string } | null;
};

// The home card's one meta line and one button for a cycle. After submitting,
// the line follows the applicant's furthest domain status rather than
// staying at "Submitted", and the button names the next thing to do.
export function portalCycleCard(cycle: PortalCycleCardInput): PortalCycleCard {
  const due = cycle.closesOn ? `Due ${cycle.closesOn}` : null;
  const statuses = cycle.domains.map((d) => d.status);

  if (cycle.applicationStatus === "Draft") {
    if (!cycle.open) {
      return { meta: "Applications closed", action: { label: "View", href: cycle.trackHref } };
    }
    return {
      meta: due ? `Draft · ${due}` : "Draft",
      action: { label: "Continue", href: cycle.applyHref },
    };
  }
  if (cycle.applicationStatus === "Withdrawn") {
    return { meta: "Withdrawn", action: { label: "View", href: cycle.trackHref } };
  }
  if (cycle.applicationStatus === "Submitted") {
    const labels = cycle.domains.map((d) => HIRING_STATUS[d.status]?.label ?? d.status);
    const meta =
      labels.length === 0
        ? "Submitted"
        : new Set(labels).size === 1
          ? labels[0]
          : cycle.domains.map((d, i) => `${d.name}: ${labels[i]}`).join(" · ");
    const label = statuses.includes("InvitedToInterview")
      ? "Book interview"
      : statuses.includes("InterviewScheduled")
        ? "View interview"
        : statuses.length > 0 && statuses.every((s) => DECIDED.has(s))
          ? "View decision"
          : "Track";
    return { meta, action: { label, href: cycle.trackHref } };
  }
  if (cycle.applicationStatus) {
    return { meta: cycle.applicationStatus, action: { label: "Track", href: cycle.trackHref } };
  }
  return {
    meta: cycle.open ? (due ?? "Open") : "Under review",
    action: cycle.open ? { label: "Apply", href: cycle.applyHref } : null,
  };
}
