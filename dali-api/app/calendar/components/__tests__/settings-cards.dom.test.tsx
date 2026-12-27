// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { WhDay } from "~/calendar/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const submit = vi.fn();
let fetcherState: { state: string; formData?: FormData } = { state: "idle" };
// The card's reset and toggle fetchers mount first; the day rows' come after.
let nextSlot = 0;
vi.mock("react-router", async () => {
  const { useState } = await import("react");
  return {
    useFetcher: () => {
      const [slot] = useState(() => nextSlot++);
      return { data: undefined, formData: undefined, ...(slot < 2 ? fetcherState : { state: "idle" }), submit, Form: "form" };
    },
  };
});
const confirm = vi.fn();
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/components/os-chrome", () => ({
  useOsChrome: () => ({ card: "", cardPad: "", heading: "", headingIcon: "" }),
}));

const { WorkingHoursCard, GeneralCalendarPrompt } = await import("~/calendar/components/settings-cards");

let container: HTMLDivElement;
let root: Root;

const day = (dayOfWeek: number, segments: WhDay["segments"]): WhDay => ({ dayOfWeek, segments });
const seg = { startMinute: 540, endMinute: 1020, location: "InPerson" } as unknown as WhDay["segments"][number];
const week = [0, 1, 2, 3, 4, 5, 6].map((d) => day(d, d >= 1 && d <= 5 ? [seg] : []));

beforeEach(async () => {
  submit.mockReset();
  confirm.mockReset().mockResolvedValue(true);
  fetcherState = { state: "idle" };
  nextSlot = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(WorkingHoursCard, { workingHours: week, hasPersisted: true })));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("WorkingHoursCard day edits", () => {
  it("says which days are on, and where each window is worked", async () => {
    const box = (d: string) => container.querySelector<HTMLInputElement>(`input[aria-label='${d} enabled']`)!;
    expect(box("Tue").checked).toBe(true);
    expect(box("Sun").checked).toBe(false);
    const place = container.querySelector("[aria-label='Tue segment 1 place']")!;
    const remote = place.querySelector<HTMLElement>("[aria-label='Remote']")!;
    await act(async () => remote.click());
    expect(submit).not.toHaveBeenCalled();
    await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Save Tue")!.click());
    expect(submit).toHaveBeenCalledOnce();
    expect(JSON.parse(submit.mock.calls[0][0].segments)).toEqual([{ ...seg, location: "Remote" }]);
  });

  it("saves only the day that changed", async () => {
    const tuesday = container.querySelector<HTMLInputElement>("input[aria-label='Tue enabled']")!;
    await act(async () => tuesday.click());
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(
      { intent: "set-working-segments", dayOfWeek: "2", segments: "[]" },
      { method: "post" },
    );
  });
});

describe("WorkingHoursCard while the week is being seeded", () => {
  it("ignores a day edit that would race the seed", async () => {
    const fd = new FormData();
    fd.set("intent", "seed-working-hours");
    fetcherState = { state: "submitting", formData: fd };
    await act(async () => root.render(createElement(WorkingHoursCard, { workingHours: week, hasPersisted: true })));
    const tuesday = container.querySelector<HTMLInputElement>("input[aria-label='Tue enabled']")!;
    expect(tuesday.disabled).toBe(true);
    await act(async () => tuesday.click());
    expect(submit).not.toHaveBeenCalled();
  });

  it("edits again once the seed has landed", async () => {
    fetcherState = { state: "idle" };
    await act(async () => root.render(createElement(WorkingHoursCard, { workingHours: week, hasPersisted: true })));
    const tuesday = container.querySelector<HTMLInputElement>("input[aria-label='Tue enabled']")!;
    expect(tuesday.disabled).toBe(false);
  });
});

describe("WorkingHoursCard reset", () => {
  const custom = [0, 1, 2, 3, 4, 5, 6].map((d) =>
    day(d, d >= 1 && d <= 5 ? [{ ...seg, startMinute: 600, endMinute: 660 } as typeof seg] : []),
  );
  const times = () =>
    Array.from(container.querySelectorAll<HTMLInputElement>("input[aria-label='Mon segment 1 start']")).map((i) => i.value);

  async function render() {
    await act(async () => root.render(createElement(WorkingHoursCard, { workingHours: custom, hasPersisted: true })));
  }

  it("draws the saved hours while nothing is resetting", async () => {
    await render();
    expect(times()).toEqual(["10:00 AM"]);
  });

  it("draws the default hours as soon as a reset is sent", async () => {
    const fd = new FormData();
    fd.set("intent", "seed-working-hours");
    fetcherState = { state: "submitting", formData: fd };
    await render();
    expect(times()).toEqual(["09:00 AM"]);
  });
});

describe("WorkingHoursCard losing custom hours", () => {
  const press = (label: string) => act(async () => container.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click());

  it.each([
    ["Working hours enabled", "Turn off working hours?", "reset-working-hours"],
    ["Reset working hours to defaults", "Reset working hours?", "seed-working-hours"],
  ])("%s asks first", async (label, title, intent) => {
    confirm.mockResolvedValueOnce(false);
    await press(label);
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title }));
    expect(submit).not.toHaveBeenCalled();
    await press(label);
    expect(submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ intent }), { method: "post" });
  });

  it("turns on without asking", async () => {
    await act(async () => root.render(createElement(WorkingHoursCard, { workingHours: week, hasPersisted: false })));
    await press("Working hours enabled");
    expect(confirm).not.toHaveBeenCalled();
    expect(submit).toHaveBeenCalledOnce();
  });
});

describe("GeneralCalendarPrompt", () => {
  const links = [{ id: "l1", provider: "Google", externalEmail: "ada@example.edu" }] as never;

  it("names the calendar it is given", async () => {
    await act(async () => root.render(createElement(GeneralCalendarPrompt, { links, calendarName: "the Studio Calendar" })));
    expect(container.textContent).toContain("Add the Studio Calendar");
    expect(container.textContent).not.toContain("General Calendar");
  });

  it("shows nothing without a Google account", async () => {
    await act(async () => root.render(createElement(GeneralCalendarPrompt, { links: [] as never, calendarName: "the lab calendar" })));
    expect(container.textContent).toBe("");
  });
});
