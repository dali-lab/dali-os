// Server-side mechanic registry (specs/archive/activities.md §5). Keyed by Activity.kind.
// Holds the behavior a mechanic needs server-side: config validation, an
// optional on-page overlay payload, the member action handler, and the
// progress/results computation. The mirrored CLIENT registry (registry.ts)
// holds the React pieces. Keep the two apart — importing a server handler into
// a client module crashes the client bundle.

import type { Activity, ActivityEvent } from "~/generated/prisma/client";
import type { ActivityTeamView } from "~/lib/activities";
import { scavengerHuntServer } from "./scavenger-hunt.server";

export type ActionOutcome = {
  ok: boolean;
  message?: string;
  data?: Record<string, unknown>;
};

export type SummarizeArgs = {
  activity: Activity;
  userId: string;
  viewerIsCore: boolean;
  userEvents: ActivityEvent[];
  allEvents: ActivityEvent[];
  /**
   * Team scoring (activity.scoring === "Team"): every team on the activity, and
   * the viewer's own. Empty / null for an Individual activity. A mechanic that
   * scores pools points per team instead of per member when these are set;
   * one that doesn't score can ignore them.
   */
  teams: ActivityTeamView[];
  viewerTeam: ActivityTeamView | null;
};

export type MechanicServer = {
  kind: string;
  /** Validate + normalize config on write; throws on invalid input. */
  parseConfig(input: unknown): unknown;
  /**
   * Optional safe-to-send payload for the mechanic's on-page overlay on this
   * path. Omit — or return null — for mechanics that render nothing on the page
   * itself (the scavenger hunt lives entirely in its modal).
   */
  overlayPayload?(activity: Activity, pathname: string): unknown;
  /** Optional per-member secrets the surface may show, e.g. codes a member has earned. */
  unlocks?(activity: Activity, userId: string): Promise<Record<string, string>>;
  /** Handle a member action on the activity surface. */
  onAction(args: {
    activity: Activity;
    userId: string;
    input: Record<string, unknown>;
  }): Promise<ActionOutcome>;
  /** Compute what the surface renders: per-user progress + (optional) results. */
  summarize(args: SummarizeArgs): { progress: unknown; results: unknown };
  /**
   * Optional short label for the shell bar (e.g. "3/8 found"), derived from the
   * events that count for this member: their own in an Individual activity,
   * their whole team's in a Team one (a partner's find is the member's find).
   * Omit — or return null — for mechanics with nothing to count (e.g. a theme).
   * Kept cheap: the layout loader calls it per navigation.
   */
  bannerSummary?(activity: Activity, events: ActivityEvent[]): string | null;
};

const MECHANICS: Record<string, MechanicServer> = {
  [scavengerHuntServer.kind]: scavengerHuntServer,
};

export function mechanicServer(kind: string): MechanicServer | undefined {
  return MECHANICS[kind];
}
