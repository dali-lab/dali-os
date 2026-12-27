import { expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { jobByName, resolveJobSettings } from "~/jobs/registry";

it("ships off, and only reports when run", () => {
  const job = jobByName("doc-version-prune")!;
  expect(job.enabledByDefault).toBe(false);
  expect(resolveJobSettings(job, {})).toEqual({ deleteVersions: 0, keepAllDays: 7, hourlyUntilDays: 30, dailyUntilDays: 365 });
});
