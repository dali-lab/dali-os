import { describe, expect, it } from "vitest";
import { appHourlyUsd, flyCostSummary, FLY_PRICING, machineMonthlyUsd } from "../fly-cost";
import { app, machine } from "./fleet-fixture";

describe("Fly rates", () => {
  it("are the ones published at docs.fly.io/about/pricing on 2026-12-04", () => {
    expect(FLY_PRICING).toMatchObject({
      readOn: "2026-12-04",
      sharedCpuMonth: 2.19,
      performanceCpuMonth: 33,
      extraRamGbMonth: 6,
      monthHours: 720,
    });
  });
});

describe("machineMonthlyUsd", () => {
  it.each([
    [{ cpuKind: "shared", cpus: 1, memoryMb: 256 }, 2.19],
    [{ cpuKind: "shared", cpus: 1, memoryMb: 512 }, 3.69],
    [{ cpuKind: "shared", cpus: 1, memoryMb: 1024 }, 6.7],
    [{ cpuKind: "shared", cpus: 2, memoryMb: 2048 }, 13.39],
    [{ cpuKind: "performance", cpus: 1, memoryMb: 2048 }, 33],
    [{ cpuKind: "performance", cpus: 2, memoryMb: 4096 }, 66],
  ])("prices %j near the published $%s", (size, price) => {
    expect(machineMonthlyUsd(size)).toBeCloseTo(price, 1);
  });

  it("extends the shared rate to 4x and 8x, which Fly doesn't list", () => {
    expect(machineMonthlyUsd({ cpuKind: "shared", cpus: 4, memoryMb: 1024 })).toBeCloseTo(4 * 2.19, 5);
  });

  it("has no price for an unknown kind", () => {
    expect(machineMonthlyUsd({ cpuKind: "", cpus: 0, memoryMb: 0 })).toBeNull();
  });
});

describe("appHourlyUsd", () => {
  it("averages the machines that run", () => {
    const small = machine({ id: "1", memoryMb: 256 });
    const stopped = machine({ id: "2", state: "stopped", cpuKind: "performance", memoryMb: 2048 });
    expect(appHourlyUsd([small, stopped])).toBeCloseTo(2.19 / 720, 6);
  });

  it("falls back to every machine when none runs", () => {
    expect(appHourlyUsd([machine({ state: "stopped", memoryMb: 256 })])).toBeCloseTo(2.19 / 720, 6);
  });

  it("is null with no machines", () => {
    expect(appHourlyUsd([])).toBeNull();
  });
});

describe("flyCostSummary", () => {
  const now = new Date("2026-12-10T00:00:00Z");
  const apps = [app("web", [machine({ memoryMb: 256 })])];
  const hours = (day: string, h: number) => ({ day, app: "web", machine_hours: h });

  it("sums machine hours at the app's rate, split by month", () => {
    const s = flyCostSummary([hours("2026-11-30", 24), hours("2026-12-01", 24), hours("2026-12-02", 12)], apps, now)!;
    expect(s.thisMonth).toBeCloseTo((36 * 2.19) / 720, 6);
    expect(s.lastMonth).toBeCloseTo((24 * 2.19) / 720, 6);
  });

  it("has no last month figure when the history doesn't reach it", () => {
    expect(flyCostSummary([hours("2026-12-01", 24)], apps, now)!.lastMonth).toBeNull();
  });

  it("skips days without hours and apps outside the project", () => {
    const s = flyCostSummary([{ day: "2026-12-01", app: "web", machine_hours: null }, { day: "2026-12-01", app: "other", machine_hours: 24 }], apps, now)!;
    expect(s.thisMonth).toBe(0);
  });

  it("is null when no app has a known size", () => {
    expect(flyCostSummary([hours("2026-12-01", 24)], [app("web", [])], now)).toBeNull();
  });
});
