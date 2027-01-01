import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const config = readFileSync(resolve(process.cwd(), "fly.staging.toml"), "utf8");
const services = config
  .split(/^(?=\[)/m)
  .filter((section) => /^\[http_service\]|^\[\[services\]\]/.test(section));

describe("fly.staging.toml", () => {
  it("covers the web and collab ports", () => {
    expect(services.map((s) => s.match(/internal_port = (\d+)/)?.[1])).toEqual(["3000", "3002"]);
  });

  it.each(services)("lets the machine sleep when idle and wake on demand: %s", (service) => {
    expect(service).toMatch(/^\s*auto_stop_machines = "stop"$/m);
    expect(service).toMatch(/^\s*auto_start_machines = true$/m);
    expect(service).toMatch(/^\s*min_machines_running = 0$/m);
  });
});
