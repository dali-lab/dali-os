import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/env.server", () => ({ getEnv: () => ({}) }));

import { deployWorkflow, flyToml } from "../deploy-files";

describe("deploy files", () => {
  it("writes a fly.toml that sleeps when idle in Virginia", () => {
    const toml = flyToml("trail-map", "shared-1x-1gb");
    expect(toml).toContain('app = "trail-map"');
    expect(toml).toContain('primary_region = "iad"');
    expect(toml).toContain('auto_stop_machines = "stop"');
    expect(toml).toContain("auto_start_machines = true");
    expect(toml).toContain("min_machines_running = 0");
    expect(toml).toContain('size = "shared-cpu-1x"');
    expect(toml).toContain('memory = "1024mb"');
  });

  it("uses the chosen size", () => {
    expect(flyToml("a-b", "shared-2x-2gb")).toContain('size = "shared-cpu-2x"');
    expect(flyToml("a-b", "shared-2x-2gb")).toContain('memory = "2048mb"');
  });

  it("deploys on push to main with the repo secret", () => {
    const wf = deployWorkflow();
    expect(wf).toContain("branches: [main]");
    expect(wf).toContain("workflow_dispatch");
    expect(wf).toContain("flyctl deploy");
    expect(wf).toContain("${{ secrets.FLY_API_TOKEN }}");
  });
});
