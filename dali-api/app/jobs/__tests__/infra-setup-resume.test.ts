import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/infra/setup/run.server", () => ({ resumeStaleRuns: vi.fn(async () => 2) }));

import { resumeStaleRuns } from "~/lib/infra/setup/run.server";
import { runInfraSetupResume } from "~/jobs/infra-setup-resume.server";

describe("infra-setup-resume", () => {
  it("resumes stale runs at the job's clock and reports how many", async () => {
    const now = new Date("2026-12-05T12:00:00Z");
    expect(await runInfraSetupResume({ now, lastSuccessAt: null, settings: {} } as never)).toEqual({ items: 2 });
    expect(resumeStaleRuns).toHaveBeenCalledWith(now);
  });
});
