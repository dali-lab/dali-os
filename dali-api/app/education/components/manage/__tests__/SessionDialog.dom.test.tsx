// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type * as RepeatFieldModule from "~/calendar/components/RepeatField";

vi.mock("~/calendar/components/RepeatField", async (orig) => ({
  ...(await orig<typeof RepeatFieldModule>()),
  RepeatField: ({ onChange }: { onChange: (spec: RepeatFieldModule.RepeatSpec) => void }) => (
    <button type="button" onClick={() => onChange({ freq: "weekly", interval: 1, byDay: [3], end: { type: "on", date: "2026-12-16" } })}>
      Weekly to Dec 16
    </button>
  ),
}));

import { SessionDialog } from "../SessionDialog";
import { button, mountCourse, press } from "./fixtures";

const zone = process.env.TZ;
beforeEach(() => void (process.env.TZ = "America/Los_Angeles"));
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

it("ends a repeat on the last day in Eastern time, whatever zone the device is in", async () => {
  const draft = { date: "2026-12-02", start: "18:00", end: "19:00", title: "", location: "", recordingUrl: "", notes: "", journeyModuleIds: [] };
  await mountCourse(<SessionDialog state={{ kind: "new", draft }} onClose={vi.fn()} terms={[]} />);
  await press(button("Weekly to Dec 16"));
  expect(document.body.querySelector<HTMLInputElement>('input[name="recurrence"]')!.value).toContain("UNTIL=20261217T045959Z");
});
