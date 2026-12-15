import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function NoApplicationCyclesState({ isCore }: { isCore: boolean }) {
  return isCore ? (
    <EmptyState art="application-stack" title="No application cycles yet">
      Applications for each cycle show up here once one opens.
    </EmptyState>
  ) : (
    <EmptyState art="application-stack" title="No cycles to review">
      Cycles you're assigned to review show up here.
    </EmptyState>
  );
}

export function NoAcceptedApplicantsState({ inDomain, allCycles }: { inDomain: boolean; allCycles: boolean }) {
  const scope = inDomain ? "in this domain" : "";
  const cycles = allCycles ? "across cycles" : "in this cycle";
  return (
    <EmptyState art="person-check" title="No accepted applicants yet">
      {`Applicants accepted ${[scope, cycles].filter(Boolean).join(" ")} show up here for onboarding.`}
    </EmptyState>
  );
}

export function NoInterviewsState({ filtered }: { filtered: boolean }) {
  return filtered ? (
    <EmptyState art="search" title="No interviews match these filters" />
  ) : (
    <EmptyState art="week-slot" title="No interviews scheduled yet">
      Interviews booked for this cycle show up here with their reviewers.
    </EmptyState>
  );
}
