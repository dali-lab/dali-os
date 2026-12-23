import { createContext, useContext, type ReactNode } from "react";
import type { ActiveActivity } from "~/lib/activities";

// The activities live for THIS user right now, resolved server-side in the
// layout loader (resolveActiveActivitiesForUser) and plumbed here — the same
// pattern as FeatureFlagsProvider. Mounting this in both the shell and the
// embedded branch covers the banner (shell) and the on-page overlay.
//
// Empty array = nothing live → the banner and
// overlay render nothing.

const ActivitiesContext = createContext<ActiveActivity[]>([]);

export function ActivitiesProvider({
  activities,
  children,
}: {
  activities: ActiveActivity[];
  children: ReactNode;
}) {
  return (
    <ActivitiesContext.Provider value={activities}>
      {children}
    </ActivitiesContext.Provider>
  );
}

export function useActiveActivities(): ActiveActivity[] {
  return useContext(ActivitiesContext);
}

export const OPEN_ACTIVITY_EVENT = "dali:open-activity";
export type OpenActivityDetail = { id: string; prefill?: string };

/** Open an activity's modal from anywhere on the page, optionally with a code typed in. */
export function openActivity(detail: OpenActivityDetail) {
  window.dispatchEvent(new CustomEvent<OpenActivityDetail>(OPEN_ACTIVITY_EVENT, { detail }));
}
