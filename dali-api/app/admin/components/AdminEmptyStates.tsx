import { Button } from "~/components/ui/Button";
import { NoResults } from "~/components/ui/empty-state/NoResults";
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

export function JobsEmpty({ filtered = false, onClear }: { filtered?: boolean; onClear?: () => void } = {}) {
  if (filtered) {
    return (
      <NoResults title="No jobs match" onClear={onClear}>
        Nothing fits the search and filter.
      </NoResults>
    );
  }
  return (
    <EmptyState art="repeat-loop" title="No jobs registered">
      Jobs from the registry show up here with their last run.
    </EmptyState>
  );
}

export function OutboundEmpty({ filtered, filterLabel, onClear }: { filtered: boolean; filterLabel?: string; onClear?: () => void }) {
  if (filtered) {
    return (
      <NoResults title="No messages match" onClear={onClear} />
    );
  }
  return (
    <EmptyState art="paper-plane" title={`No ${filterLabel ? `${filterLabel} ` : ""}messages`}>
      Email and Slack messages show up here once they are queued.
    </EmptyState>
  );
}

export function FeatureFlagsEmpty({ hasFlags, query, onClear }: { hasFlags: boolean; query: string; onClear?: () => void }) {
  if (hasFlags) {
    return (
      <NoResults title={`No flags match "${query}"`} onClear={onClear}>
        Search looks at a flag's key and name.
      </NoResults>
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

export function ActivityEmpty({ anyFilter, onClear }: { anyFilter: boolean; onClear?: () => void }) {
  if (anyFilter) {
    return (
      <NoResults title="No activity matches" onClear={onClear} />
    );
  }
  return (
    <EmptyState art="recent" title="No activity on this page">
      Sign-ins, edits and admin changes show up here.
    </EmptyState>
  );
}

export function SiteUsersEmpty({ filtered, onClear }: { filtered: boolean; onClear?: () => void }) {
  if (filtered) {
    return (
      <NoResults title="No users match" onClear={onClear} />
    );
  }
  return (
    <EmptyState art="people-row" title="No users yet">
      Anyone who signs in to the site shows up here.
    </EmptyState>
  );
}

export function GamesEmpty() {
  return (
    <EmptyState art="bar-chart" title="No tunnel runs in this range">
      Scores and how runs end show up here once someone plays.
    </EmptyState>
  );
}

export function ServiceAccountsEmpty({ onNew }: { onNew: () => void }) {
  return (
    <EmptyState art="card-plus" title="No service accounts yet" actions={<Button onClick={onNew}>New service account</Button>}>
      Add one for a kiosk, a website or a bot that should keep working when people graduate.
    </EmptyState>
  );
}

export function ReconcileEmpty({ onUpload }: { onUpload: () => void }) {
  return (
    <EmptyState art="statement-upload" title="No timesheet data for this term yet" actions={<Button onClick={onUpload}>Upload CSV</Button>}>
      Upload a TimesheetX CSV export to compare actual hours with DALI OS staffing.
    </EmptyState>
  );
}
