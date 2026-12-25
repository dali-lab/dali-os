export type TrackerTopLevelStage = "ApplicationOpen" | "ApplicationsClosed" | "Pending" | "Draft" | "Withdrawn";

/** The whole-page state on /portal/hiring, or null when per-domain cards carry it. */
export function trackerTopLevelStage(args: {
  applicationStatus: string | null;
  domainApplicationCount: number;
  hasApplication: boolean;
  allDomainsClosed: boolean;
  cycleStatus: string | null;
}): TrackerTopLevelStage | null {
  const { applicationStatus, domainApplicationCount, hasApplication, allDomainsClosed, cycleStatus } = args;
  if (applicationStatus === "Withdrawn") return "Withdrawn";
  if (applicationStatus === "Draft") return cycleStatus === "Open" ? "Draft" : "ApplicationsClosed";
  if (domainApplicationCount === 0) {
    if (applicationStatus === "Submitted") return "Pending";
    if (!hasApplication) return allDomainsClosed ? "ApplicationsClosed" : "ApplicationOpen";
  }
  return null;
}

export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  if (names.length === 2) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

/**
 * What an applicant can still do to a submitted application while the cycle is
 * Open: change it while one of their own domains is open, otherwise add an open
 * domain. Null when there is nothing.
 */
export function submittedEditAction(args: {
  cycleStatus: string | null;
  applicationStatus: string | null;
  hasOpenSelectedDomain: boolean;
  addableDomainNames: string[];
}): { label: string; adds: boolean; note: string | null } | null {
  const { cycleStatus, applicationStatus, hasOpenSelectedDomain, addableDomainNames: names } = args;
  if (cycleStatus !== "Open" || applicationStatus !== "Submitted") return null;
  if (hasOpenSelectedDomain) return { label: "Edit application", adds: false, note: null };
  if (names.length === 0) return null;
  const one = names.length === 1;
  return {
    label: one ? `Add ${names[0]}` : "Add a domain",
    adds: true,
    note: `${joinNames(names)} ${one ? "is" : "are"} still open. You can add ${one ? "it" : "them"} to your application.`,
  };
}
