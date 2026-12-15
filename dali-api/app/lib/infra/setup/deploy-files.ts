import { FLY_REGION, SIZE_PRESETS, type SizeKey } from "./types";
import { PLACEHOLDER_PORT } from "~/lib/infra/fly.server";

export const FLY_TOML_PATH = "fly.toml";
export const DEPLOY_WORKFLOW_PATH = ".github/workflows/fly-deploy.yml";
export const DEPLOY_WORKFLOW_FILE = "fly-deploy.yml";

export function flyToml(appName: string, size: SizeKey): string {
  const preset = SIZE_PRESETS.find((p) => p.key === size) ?? SIZE_PRESETS[1];
  return `app = "${appName}"
primary_region = "${FLY_REGION}"

[http_service]
  internal_port = ${PLACEHOLDER_PORT}
  force_https = true
  auto_stop_machines = "stop"
  auto_start_machines = true
  min_machines_running = 0

[[vm]]
  size = "shared-cpu-${preset.cpus}x"
  memory = "${preset.memoryMb}mb"
`;
}

export function deployWorkflow(): string {
  return `name: Fly deploy
on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  deploy:
    runs-on: ubuntu-latest
    concurrency: fly-deploy
    steps:
      - uses: actions/checkout@v4
      - uses: superfly/flyctl-actions/setup-flyctl@master
      - run: flyctl deploy --remote-only
        env:
          FLY_API_TOKEN: \${{ secrets.FLY_API_TOKEN }}
`;
}
