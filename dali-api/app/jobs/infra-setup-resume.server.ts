import type { JobContext, JobResult } from "~/jobs/registry";
import { resumeStaleRuns } from "~/lib/infra/setup/run.server";

export async function runInfraSetupResume(ctx: JobContext): Promise<JobResult> {
  const items = await resumeStaleRuns(ctx.now);
  return { items };
}
