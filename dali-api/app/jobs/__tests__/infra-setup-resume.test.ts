import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/infra/setup/run.server", () => ({ resumeStaleRuns: vi.fn() }));

import { resumeStaleRuns } from "~/lib/infra/setup/run.server";
import { runInfraSetupResume } from "~/jobs/infra-setup-resume.server";

const now = new Date("2026-12-05T12:00:00Z");
const ctx = { now, lastSuccessAt: null, settings: {} } as never;

beforeEach(() => vi.mocked(resumeStaleRuns).mockReset());

describe("infra-setup-resume", () => {
  it("resumes stale runs at the job's clock and reports how many", async () => {
    vi.mocked(resumeStaleRuns).mockResolvedValue({ resumed: 2, failures: [] });
    expect(await runInfraSetupResume(ctx)).toEqual({ items: 2, failed: 0, errors: [] });
    expect(resumeStaleRuns).toHaveBeenCalledWith(now);
  });

  it("counts runs that could not be resumed as failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(resumeStaleRuns).mockResolvedValue({ resumed: 1, failures: [{ runId: "r2", error: new Error("db down") }] });
    expect(await runInfraSetupResume(ctx)).toEqual({ items: 1, failed: 1, errors: ["run r2: db down"] });
  });
});
