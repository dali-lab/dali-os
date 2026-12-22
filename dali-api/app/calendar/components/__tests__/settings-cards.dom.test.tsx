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
  Element.prototype.scrollIntoView = vi.fn();
  submit.mockReset();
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

const dayToggle = (name: string) => [...container.querySelectorAll("label")]
  .find((l) => l.textContent === name)!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;

describe("WorkingHoursCard day edits", () => {
  const field = (part: string) => container.querySelector<HTMLInputElement>(`input[aria-label="Mon segment ${part}"]`)!;
  const press = (label: string) => act(() => {
    [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!.click();
  });

  function enter(part: string, text: string) {
    const el = field(part);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => { el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  }

  it("saves split shifts of arbitrary length together without inserting a one-hour block", () => {
    expect(container.querySelector('[aria-label="Mon segment 1 start options"]')).toBeNull();
    enter("1 end", "11:37am");
    press("Add segment");
    expect(field("2 start").value).toBe("");
    expect(field("2 end").value).toBe("");
    enter("2 start", "1:15 pm");
    enter("2 end", "18:40");
    const location = container.querySelector('[aria-label="Mon segment 2 location"]')!;
    const [inPerson, remote] = location.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    expect(inPerson.textContent).toBe("In person");
    expect(remote.textContent).toBe("Remote");
    act(() => remote.click());
    expect(remote.getAttribute("aria-checked")).toBe("true");
    expect(submit).not.toHaveBeenCalled();
    press("Save Mon");
    expect(JSON.parse(submit.mock.calls[0][0].segments)).toEqual([
      { startMinute: 540, endMinute: 697, location: "InPerson" },
      { startMinute: 795, endMinute: 1120, location: "Remote" },
    ]);
  });

  it("supports keyboard location changes and restores the saved location on cancel", () => {
    const location = container.querySelector('[aria-label="Mon segment 1 location"]')!;
    const [inPerson, remote] = location.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    act(() => {
      inPerson.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(remote.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(remote);
    press("Cancel");
    expect(inPerson.getAttribute("aria-checked")).toBe("true");
    expect(submit).not.toHaveBeenCalled();
  });

  it("keeps invalid ranges editable and lets the user cancel the entire draft", () => {
    press("Add segment");
    press("Save Mon");
    expect(container.textContent).toContain("Choose a start");
    enter("2 start", "4pm");
    enter("2 end", "3pm");
    press("Save Mon");
    expect(container.textContent).toContain("end after");
    enter("2 end", "6pm");
    press("Save Mon");
    expect(container.textContent).toContain("overlap");
    press("Cancel");
    expect(field("2 start")).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });

  it("allows a short late shift ending at midnight", () => {
    enter("1 start", "23:41");
    enter("1 end", "12am");
    press("Save Mon");
    expect(JSON.parse(submit.mock.calls[0][0].segments)[0]).toMatchObject({ startMinute: 1421, endMinute: 1440 });
  });

  it("saves only the day that changed", async () => {
    const tuesday = dayToggle("Tuesday");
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
    const tuesday = dayToggle("Tuesday");
    expect(tuesday.disabled).toBe(true);
    await act(async () => tuesday.click());
    expect(submit).not.toHaveBeenCalled();
  });

  it("edits again once the seed has landed", async () => {
    fetcherState = { state: "idle" };
    await act(async () => root.render(createElement(WorkingHoursCard, { workingHours: week, hasPersisted: true })));
    const tuesday = dayToggle("Tuesday");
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
    expect(times()).toEqual(["9:00 AM"]);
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
