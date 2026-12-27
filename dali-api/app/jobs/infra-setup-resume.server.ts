import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures } from "~/lib/job-failures.server";
import { resumeStaleRuns } from "~/lib/infra/setup/run.server";

export async function runInfraSetupResume(ctx: JobContext): Promise<JobResult> {
  const { resumed, failures: failed } = await resumeStaleRuns(ctx.now);
  const failures = jobFailures("infra-setup-resume");
  for (const f of failed) failures.record(`run ${f.runId}`, f.error);
  return { items: resumed, ...failures.result() };
}
