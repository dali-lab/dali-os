import { act } from "react";
import type { SetupRunView, SetupStepKey, SetupStepState } from "~/lib/infra/setup/types";
import { SETUP_STEP_KEYS } from "~/lib/infra/setup/types";

export async function typeInto(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

export function fieldByLabel(label: string): HTMLInputElement {
  const el = [...document.body.querySelectorAll("label")].find((l) => l.querySelector("span")?.textContent === label);
  if (!el) throw new Error(`No field labelled ${label}`);
  return el.querySelector("input")!;
}

export const settle = (ms = 0) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

export function buttonByText(text: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
}

export function makeRun(over: Omit<Partial<SetupRunView>, "steps"> & { steps?: Partial<Record<SetupStepKey, SetupStepState>> } = {}): SetupRunView {
  const done = (message: string): SetupStepState => ({
    status: "done",
    message,
    startedAt: "2026-12-05T12:00:00.000Z",
    finishedAt: "2026-12-05T12:00:12.000Z",
  });
  const steps = {
    database: done("Production and staging branches, 1,000 CU-hour limit"),
    app: done("trail-conditions-map.fly.dev"),
    repo: done("dali-lab/trail-conditions-map from react-router-postgres-template"),
    connect: done("DATABASE_URL on the app, deploy token on the repo"),
    deployFiles: done("fly.toml and the deploy workflow added"),
    team: done("GitHub team trail-conditions-map · Vaultwarden group made"),
    firstDeploy: { ...done("trail-conditions-map.fly.dev is live"), link: { label: "Open site ↗", href: "https://trail-conditions-map.fly.dev" } },
    ...over.steps,
  } as Record<SetupStepKey, SetupStepState>;
  for (const k of SETUP_STEP_KEYS) if (!steps[k]) steps[k] = { status: "not_started" };
  const { steps: _ignored, ...rest } = over;
  void _ignored;
  return {
    id: "run1",
    projectId: "p1",
    status: "finished",
    cancelRequested: false,
    startedByName: "Ada Lovelace",
    createdAt: "2026-12-05T12:00:00.000Z",
    finishedAt: "2026-12-05T12:01:50.000Z",
    steps,
    resources: [],
    siteUrl: "https://trail-conditions-map.fly.dev",
    flyInvite: null,
    executing: false,
    ...rest,
  };
}
