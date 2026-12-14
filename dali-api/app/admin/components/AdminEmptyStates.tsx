import type { ReactNode } from "react";
import { EmptyState, type EmptyStateArt } from "~/components/ui/empty-state/EmptyState";

export function AnalyticsEmpty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <EmptyState art="bar-chart" title={title}>
      {children}
    </EmptyState>
  );
}

export function PayrollEmpty({
  title,
  art = "timesheet",
  children,
}: {
  title?: string;
  art?: EmptyStateArt;
  children?: ReactNode;
}) {
  return (
    <EmptyState art={art} title={title}>
      {children}
    </EmptyState>
  );
}

export function JobsEmpty({ filtered = false }: { filtered?: boolean } = {}) {
  if (filtered) {
    return (
      <EmptyState art="search" title="No jobs match">
        Jobs whose name or description matches, under the picked filter, show up here.
      </EmptyState>
    );
  }
  return (
    <EmptyState art="repeat-loop" title="No jobs registered">
      Jobs from the registry show up here with their last run.
    </EmptyState>
  );
}

export function OutboundEmpty({ filtered, filterLabel }: { filtered: boolean; filterLabel?: string }) {
  if (filtered) {
    return (
      <EmptyState art="search" title="No messages match this filter" />
    );
  }
  return (
    <EmptyState art="paper-plane" title={`No ${filterLabel ? `${filterLabel} ` : ""}messages`}>
      Email and Slack messages show up here once they are queued.
    </EmptyState>
  );
}

export function FeatureFlagsEmpty({ hasFlags, query }: { hasFlags: boolean; query: string }) {
  if (hasFlags) {
    return (
      <EmptyState art="search" title={`No flags match "${query}"`}>
        Flags whose key or name matches show up here.
      </EmptyState>
    );
  }
  return (
    <EmptyState art="toggles" title="No flags registered">
      Flags added in feature-flags.ts show up here with their targeting.
    </EmptyState>
  );
}

export function AiUsageEmpty() {
  return (
    <EmptyState art="sparkle-meter" title="No AI usage in this range">
      Requests and tokens from Ask DALI and the writing assistant show up here.
    </EmptyState>
  );
}

export function SecurityEmpty({ kind, title }: { kind: "block" | "trust"; title: string }) {
  return (
    <EmptyState art="shield-check" title={title}>
      {kind === "block"
        ? "Addresses that get blocked show up here."
        : "Trusted networks show up here once they are added."}
    </EmptyState>
  );
}

export function ActivityEmpty({ anyFilter }: { anyFilter: boolean }) {
  if (anyFilter) {
    return (
      <EmptyState art="search" title="No activity matches these filters" />
    );
  }
  return (
    <EmptyState art="recent" title="No activity on this page">
      Sign-ins, edits and admin changes show up here.
    </EmptyState>
  );
}

export function SiteUsersEmpty({ filtered }: { filtered: boolean }) {
  if (filtered) {
    return (
      <EmptyState art="search" title="No users match that search" />
    );
  }
  return (
    <EmptyState art="people-row" title="No users yet">
      Anyone who signs in to the site shows up here.
    </EmptyState>
  );
}
