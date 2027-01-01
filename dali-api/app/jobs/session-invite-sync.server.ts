import { syncSessionInvites } from "~/education/lib/session-invite-sync.server";
import type { JobContext, JobResult } from "~/jobs/registry";

export function runSessionInviteSync({ now }: JobContext): Promise<JobResult> {
  return syncSessionInvites({ now });
}
