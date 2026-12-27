import type { StatusMeaning } from "~/lib/status-meaning";
import { applicantStatus } from "~/hiring/lib/applicant-status";
import { joinNames } from "~/hiring/lib/tracker-stage";
import { formatDeadline } from "~/lib/display";

export type HomeCycle = {
  id: string;
  name: string;
  open: boolean;
  /** The applicant's own deadline once they applied, else the last one. */
  closeDate: string | null;
  someCloseEarlier: boolean;
  applicationStatus: string | null;
  domains: { id: string; name: string; status: string; open: boolean; closeDate: string | null; sent?: boolean }[];
  applyHref: string;
  trackHref: string;
};

export type HomeCourse = { id: string; title: string; openAssignments: number };

export type WaitingItem = {
  key: string;
  kind: "interview" | "application" | "assignments";
  title: string;
  detail: string;
  action: { label: string; href: string };
};

const closes = (iso: string | null) => (iso ? ` Closes ${formatDeadline(iso)}.` : "");

/** What only this person can move along, soonest kind first. */
export function waitingOnYou(cycles: HomeCycle[], courses: HomeCourse[]): WaitingItem[] {
  const live = cycles.filter((c) => c.applicationStatus && c.applicationStatus !== "Withdrawn");
  const interviews = live.flatMap((c) =>
    c.domains
      .filter((d) => d.status === "InvitedToInterview")
      .map((d): WaitingItem => ({
        key: `interview-${d.id}`,
        kind: "interview",
        title: `Pick a time for your ${d.name} interview`,
        detail: `${c.name} application`,
        action: { label: "Pick a time", href: c.trackHref },
      })),
  );
  const unfinished = live.flatMap((c): WaitingItem[] => {
    if (!c.open) return [];
    const left = c.domains.filter((d) => d.status === "ApplicationOpen" && d.open);
    if (left.length === 0 && c.domains.length > 0) {
      if (c.applicationStatus !== "Draft") return [];
      const returning = c.domains.some((d) => d.sent);
      return [{
        key: `application-${c.id}`,
        kind: "application",
        title: `Finish your ${c.name} application`,
        detail: (returning ? "Submit it again to send it back into review." : "Add an open domain, then submit.") + closes(c.closeDate),
        action: { label: "Edit application", href: c.applyHref },
      }];
    }
    const soonest = left.map((d) => d.closeDate).filter((d): d is string => !!d).sort()[0] ?? c.closeDate;
    return [{
      key: `application-${c.id}`,
      kind: "application",
      title: `Finish your ${c.name} application`,
      detail:
        (left.length === 0
          ? "Pick a domain, then submit."
          : `${joinNames(left.map((d) => d.name))} ${left.length === 1 ? "is" : "are"} not submitted yet.`) + closes(soonest),
      action: { label: "Edit application", href: c.applyHref },
    }];
  });
  const assignments = courses
    .filter((o) => o.openAssignments > 0)
    .map((o): WaitingItem => ({
      key: `assignments-${o.id}`,
      kind: "assignments",
      title: `${o.openAssignments} open assignment${o.openAssignments === 1 ? "" : "s"}`,
      detail: o.title,
      action: { label: "Open course", href: `/portal/education/${o.id}` },
    }));
  return [...interviews, ...unfinished, ...assignments];
}

export type ApplicationRow = {
  key: string;
  title: string;
  detail: string;
  href: string | null;
  status: { label: string; dot: StatusMeaning } | null;
  apply: boolean;
};

/** One row for each domain applied to, and one to apply for each cycle not started. */
export function applicationRows(cycles: HomeCycle[]): ApplicationRow[] {
  return cycles.flatMap((c): ApplicationRow[] => {
    if (!c.applicationStatus) {
      const detail = !c.open
        ? "Applications are closed."
        : `Applications are open.${closes(c.closeDate)}${c.someCloseEarlier ? " Some domains close earlier." : ""}`;
      return [{ key: c.id, title: c.name, detail, href: c.open ? c.applyHref : null, status: null, apply: c.open }];
    }
    const href = c.applicationStatus === "Draft" && c.open ? c.applyHref : c.trackHref;
    const rows = c.domains.map((d) => ({
      key: `${c.id}-${d.id}`,
      title: c.name,
      detail: d.name,
      href,
      status: applicantStatus(d.status, d.open),
      apply: false,
    }));
    if (rows.length > 0) return rows;
    const status = applicantStatus(
      c.applicationStatus === "Withdrawn" ? "Withdrawn" : c.applicationStatus === "Submitted" ? "Pending" : "ApplicationOpen",
      c.open,
    );
    return [{ key: c.id, title: c.name, detail: "No domain picked", href, status, apply: false }];
  });
}
