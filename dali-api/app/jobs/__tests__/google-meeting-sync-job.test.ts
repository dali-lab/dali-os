import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/calendar/lib/google-reconcile.server", () => ({ runGoogleMeetingSync: vi.fn(), reconcileBeforeSend: vi.fn() }));

import { JOBS, resolveJobSettings } from "~/jobs/registry";
import { runGoogleMeetingSync } from "~/calendar/lib/google-reconcile.server";

describe("google-meeting-sync job", () => {
  const job = JOBS.find((j) => j.name === "google-meeting-sync")!;

  it("runs every fifteen minutes through the reconcile handler", () => {
    expect(job.intervalMinutes).toBe(15);
    expect(job.handler).toBe(runGoogleMeetingSync);
  });

  it("bounds the meetings read per run, and a hand-edited value falls back to the default", () => {
    expect(resolveJobSettings(job, {})).toEqual({ maxMeetings: 40 });
    expect(resolveJobSettings(job, { maxMeetings: 80 })).toEqual({ maxMeetings: 80 });
    expect(resolveJobSettings(job, { maxMeetings: 5000 })).toEqual({ maxMeetings: 40 });
  });
});
