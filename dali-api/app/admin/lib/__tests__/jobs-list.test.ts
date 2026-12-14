import { describe, expect, it } from "vitest";
import { filterCounts, formatInterval, matchesJobFilter, matchesJobQuery, sortJobs } from "../jobs-list";
import type { JobHealth } from "~/jobs/health";

describe("matchesJobFilter", () => {
  it.each<[JobHealth, boolean]>([
    ["failing", true],
    ["warning", true],
    ["overdue", true],
    ["ok", false],
    ["running", false],
    ["paused", false],
    ["never", false],
  ])("counts %s as needing attention: %s", (health, expected) => {
    expect(matchesJobFilter(health, "attention")).toBe(expected);
  });

  it("keeps only paused jobs under Paused, and everything under All", () => {
    expect(matchesJobFilter("paused", "paused")).toBe(true);
    expect(matchesJobFilter("failing", "paused")).toBe(false);
    expect(matchesJobFilter("failing", "all")).toBe(true);
  });
});

describe("matchesJobQuery", () => {
  const job = { name: "outbound-drain", description: "Sends queued email and Slack" };

  it("matches the name or description, ignoring case and spaces", () => {
    expect(matchesJobQuery(job, "  DRAIN ")).toBe(true);
    expect(matchesJobQuery(job, "slack")).toBe(true);
    expect(matchesJobQuery(job, "")).toBe(true);
    expect(matchesJobQuery(job, "digest")).toBe(false);
  });
});

describe("sortJobs", () => {
  it("puts failing, overdue and partial failures first, paused last, then by name", () => {
    const jobs = [
      { name: "b", health: "ok" },
      { name: "z", health: "paused" },
      { name: "a", health: "ok" },
      { name: "w", health: "warning" },
      { name: "o", health: "overdue" },
      { name: "f", health: "failing" },
      { name: "r", health: "running" },
    ] satisfies { name: string; health: JobHealth }[];
    expect(sortJobs(jobs).map((j) => j.name)).toEqual(["f", "o", "w", "r", "a", "b", "z"]);
  });

  it("leaves the input alone", () => {
    const jobs = [{ name: "b", health: "ok" as const }, { name: "a", health: "ok" as const }];
    sortJobs(jobs);
    expect(jobs.map((j) => j.name)).toEqual(["b", "a"]);
  });
});

describe("filterCounts", () => {
  it("counts each filter", () => {
    const jobs: { health: JobHealth }[] = [{ health: "failing" }, { health: "warning" }, { health: "paused" }, { health: "ok" }];
    expect(filterCounts(jobs)).toEqual({ all: 4, attention: 2, paused: 1 });
  });
});

describe("formatInterval", () => {
  it.each([
    [1, "Every minute"],
    [15, "Every 15 min"],
    [90, "Every 90 min"],
    [60, "Hourly"],
    [360, "Every 6 hours"],
    [1440, "Daily"],
    [10080, "Every 7 days"],
  ])("formats %i minutes as %s", (minutes, label) => {
    expect(formatInterval(minutes)).toBe(label);
  });
});
