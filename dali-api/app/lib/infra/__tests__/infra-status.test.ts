import { describe, expect, it } from "vitest";
import {
  asleepSince,
  errorShare,
  flyAppHealth,
  flyWatchItems,
  memoryPeak,
  overallLevel,
  quotaRestart,
  quotaShare,
  quotaState,
} from "../infra-status";
import { app, day, machine } from "./fleet-fixture";

const now = new Date("2026-12-02T12:00:00Z");
const quota = { activeTimeSeconds: null, computeTimeSeconds: null, writtenDataBytes: null, dataTransferBytes: null, logicalSizeBytes: null };

describe("flyAppHealth", () => {
  it("is running when a machine is started", () => {
    const h = flyAppHealth(app("a", [machine({ id: "1" }), machine({ id: "2", state: "stopped" })]));
    expect(h).toEqual({ state: "running", running: 1, total: 2, reason: null });
  });

  it("is down when a started machine has a critical check", () => {
    const h = flyAppHealth(app("a", [machine({ checks: [{ name: "http", status: "critical" }] })]));
    expect(h).toMatchObject({ state: "down", reason: "checks" });
  });

  it("does not count warning or passing checks as down", () => {
    const h = flyAppHealth(app("a", [machine({ checks: [{ name: "x", status: "warning" }, { name: "y", status: "passing" }] })]));
    expect(h.state).toBe("running");
  });

  it("ignores a failing check on a machine that is stopped", () => {
    const h = flyAppHealth(app("a", [machine({ state: "stopped", checks: [{ name: "x", status: "critical" }] })]));
    expect(h.state).toBe("asleep");
  });

  it("is asleep when nothing runs and every machine sleeps when idle", () => {
    expect(flyAppHealth(app("a", [machine({ state: "stopped" }), machine({ state: "suspended" })])).state).toBe("asleep");
  });

  it("is down when nothing runs and a machine is not set to sleep", () => {
    const h = flyAppHealth(app("a", [machine({ state: "stopped", autostop: false })]));
    expect(h).toMatchObject({ state: "down", reason: "no-machine" });
  });

  it("treats a machine swept before autostop was read as sleeping, not down", () => {
    const old = machine({ state: "stopped" });
    delete old.autostop;
    expect(flyAppHealth(app("a", [old])).state).toBe("asleep");
  });

  it("is asleep with no machines at all", () => {
    expect(flyAppHealth(app("a", []))).toMatchObject({ state: "asleep", running: 0, total: 0 });
  });
});

describe("asleepSince", () => {
  it("is the latest event on a machine that isn't running", () => {
    const a = app("a", [
      machine({ state: "stopped", lastEventAt: "2026-11-29T00:00:00Z" }),
      machine({ state: "stopped", lastEventAt: "2026-11-30T00:00:00Z" }),
      machine({ state: "started", lastEventAt: "2026-12-01T00:00:00Z" }),
    ]);
    expect(asleepSince(a)).toBe("2026-11-30T00:00:00Z");
  });

  it("is null without events", () => {
    expect(asleepSince(app("a", [machine({ state: "stopped" })]))).toBeNull();
  });
});

describe("memory", () => {
  const rows = [
    day("2026-11-28", "api", { memory_peak_bytes: 960, memory_total_bytes: 1000 }),
    day("2026-11-30", "api", { memory_peak_bytes: 500, memory_total_bytes: 1000 }),
    day("2026-11-10", "api", { memory_peak_bytes: 990, memory_total_bytes: 1000 }),
  ];

  it("finds the highest share in the last 7 days with its day", () => {
    expect(memoryPeak(rows, "api", now)).toEqual({ share: 0.96, day: "2026-11-28" });
  });

  it("ignores days without a total", () => {
    expect(memoryPeak([day("2026-12-01", "api", { memory_peak_bytes: 900 })], "api", now)).toBeNull();
  });

  it("watches only above 90% of total memory", () => {
    const at90 = [day("2026-12-01", "api", { memory_peak_bytes: 900, memory_total_bytes: 1000 })];
    expect(flyWatchItems(at90, ["api"], now)).toEqual([]);
    expect(flyWatchItems(rows, ["api"], now)).toEqual([{ kind: "memory", app: "api", share: 0.96, day: "2026-11-28" }]);
  });
});

describe("errors", () => {
  const rows = (requests: number, errors: number) => [day("2026-12-01", "api", { requests, errors_5xx: errors })];

  it("watches an app with more than 1% 5xx", () => {
    expect(flyWatchItems(rows(10_000, 150), ["api"], now)).toEqual([{ kind: "errors", app: "api", rate: 0.015 }]);
  });

  it("does not watch at exactly 1% or below", () => {
    expect(flyWatchItems(rows(10_000, 100), ["api"], now)).toEqual([]);
  });

  it("ignores apps with too little traffic to say", () => {
    expect(flyWatchItems(rows(50, 25), ["api"], now)).toEqual([]);
  });

  it("only reads the last 7 days", () => {
    const old = [day("2026-11-01", "api", { requests: 10_000, errors_5xx: 5_000 })];
    expect(errorShare(old, "api", now)).toBeNull();
  });

  it("adds up every app when none is named", () => {
    const r = [day("2026-12-01", "a", { requests: 100, errors_5xx: 1 }), day("2026-12-01", "b", { requests: 100, errors_5xx: 3 })];
    expect(errorShare(r, null, now)).toEqual({ requests: 200, errors: 4, rate: 0.02 });
  });
});

describe("quota", () => {
  it("is the largest share of the limits that suspend a database", () => {
    const q = { ...quota, computeTimeSeconds: 1000, dataTransferBytes: 100 };
    expect(quotaShare(q, { computeSeconds: 500, transferBytes: 80 })).toBe(0.8);
  });

  it("is null with no limit set and counts missing usage as zero", () => {
    expect(quotaShare(quota, { computeSeconds: 5, transferBytes: 5 })).toBeNull();
    expect(quotaShare({ ...quota, computeTimeSeconds: 1000 }, undefined)).toBe(0);
  });

  it.each([
    [null, "ok"],
    [0.75, "ok"],
    [0.76, "watch"],
    [0.99, "watch"],
    [1, "stopped"],
    [1.4, "stopped"],
  ])("reads share %s as %s", (share, state) => {
    expect(quotaState(share as number | null)).toBe(state);
  });

  it("restarts on the first of next month", () => {
    expect(quotaRestart(new Date("2026-12-19T10:00:00Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("overallLevel", () => {
  it.each([
    [{ down: 0, stopped: 0, watch: 0 }, "ok"],
    [{ down: 0, stopped: 0, watch: 2 }, "watch"],
    [{ down: 1, stopped: 0, watch: 2 }, "down"],
    [{ down: 1, stopped: 1, watch: 2 }, "stopped"],
  ])("%j is %s", (parts, level) => {
    expect(overallLevel(parts)).toBe(level);
  });
});
