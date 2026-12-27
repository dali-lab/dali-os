// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoutesStub, useLoaderData } from "react-router";
import { CalendarSettingsModal } from "~/calendar/components/CalendarSettingsModal";
import type { LoaderData } from "~/calendar/lib/types";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

const segment = { startMinute: 540, endMinute: 1020, location: "InPerson" };
let week: { dayOfWeek: number; segments: unknown[] }[] = [];
let saves = 0;
let failSave = false;

function Page() {
  const data = useLoaderData() as LoaderData;
  const [open, setOpen] = useState(true);
  if (!open) return <p>closed</p>;
  return (
    <CalendarSettingsModal
      data={data}
      hiddenCals={new Set()}
      toggleHiddenCal={() => {}}
      initialSection="hours"
      onClose={() => setOpen(false)}
    />
  );
}

const settle = (ms = 60) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
const start = () => document.querySelector<HTMLInputElement>("input[aria-label='Mon segment 1 start']")!;
const typeStart = async (value: string) => {
  await act(async () => start().focus());
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(start(), value);
    start().dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const closers = {
  Escape: () =>
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })),
  "the X": () => document.querySelector<HTMLElement>("[aria-label='Close']")!.click(),
};
const close = async (how: keyof typeof closers) => {
  await act(async () => void closers[how]());
  await settle();
};
const find = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
const press = async (text: string) => {
  await act(async () => find(text)!.click());
  await settle();
};
const commit = async (field: "start" | "end", value: string, segment = 1) => {
  const input = document.querySelector<HTMLInputElement>(`input[aria-label='Mon segment ${segment} ${field}']`)!;
  await act(async () => input.focus());
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => input.blur());
};
const alertText = () => document.querySelector("[role=alert]")?.textContent;
const asked = () => [...document.querySelectorAll("button")].some((b) => b.textContent === "Discard");

beforeEach(async () => {
  week = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, segments: d >= 1 && d <= 5 ? [segment] : [] }));
  saves = 0;
  failSave = false;
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const Stub = createRoutesStub([
    {
      path: "/calendar",
      Component: Page,
      HydrateFallback: () => null,
      loader: () => ({
        workingHours: structuredClone(week),
        hasPersistedWorkingHours: true,
        classTerm: null,
        memberClasses: [],
        classTerms: [],
        classDestinations: [],
        calendarLinks: [],
      }),
      action: async ({ request }) => {
        const form = await request.formData();
        saves += 1;
        if (failSave) return Response.json({ error: "Server said no" }, { status: 500 });
        const day = Number(form.get("dayOfWeek"));
        week[day] = { dayOfWeek: day, segments: JSON.parse(String(form.get("segments"))) };
        return { ok: true };
      },
    },
  ]);
  renderDom(
    <ToastProvider>
      <DialogProvider>
        <Stub initialEntries={["/calendar"]} />
      </DialogProvider>
    </ToastProvider>,
  );
  await settle();
});
afterEach(() => vi.unstubAllGlobals());

describe("closing calendar settings", () => {
  it.each(["Escape", "the X"] as const)("does not ask to discard a time that was already saved, with %s", async (how) => {
    await typeStart("10:00 AM");
    await act(async () => start().blur());
    expect(saves).toBe(0);
    await press("Save Mon");
    await settle(150);
    expect(saves).toBe(1);
    expect(start().value).toBe("10:00 AM");
    await close(how);
    expect(asked()).toBe(false);
    expect(document.body.textContent).toContain("closed");
  });

  it.each(["Escape", "the X"] as const)("asks before a half-typed time is lost, with %s", async (how) => {
    await typeStart("10:0");
    await close(how);
    expect(asked()).toBe(true);
    expect(document.body.textContent).not.toContain("closed");
  });
});

describe("editing a day's hours", () => {
  it("saves every change to the day at once, earliest segment first", async () => {
    await press("Add segment");
    await commit("start", "07:00 AM", 2);
    await commit("end", "08:00 AM", 2);
    expect(saves).toBe(0);
    await press("Save Mon");
    await settle(150);
    expect(saves).toBe(1);
    expect(week[1]!.segments).toEqual([{ ...segment, startMinute: 420, endMinute: 480 }, segment]);
    expect(find("Save Mon")).toBeUndefined();
  });

  it.each([
    ["end", "08:00 AM", "Each segment must end after it starts."],
    ["start", "09:00 AM", null],
  ] as const)("checks the %s before sending", async (field, value, problem) => {
    await commit(field, value);
    if (!problem) return expect(find("Save Mon")).toBeUndefined();
    await press("Save Mon");
    expect(alertText()).toBe(problem);
    expect(saves).toBe(0);
  });

  it("won't save segments that overlap", async () => {
    await press("Add segment");
    await commit("start", "04:00 PM", 2);
    await press("Save Mon");
    expect(alertText()).toBe("Segments can't overlap. Adjust the start or end time.");
    expect(saves).toBe(0);
  });

  it("goes back to the saved hours on Cancel", async () => {
    await commit("start", "10:00 AM");
    await press("Cancel");
    expect(start().value).toBe("09:00 AM");
    await close("Escape");
    expect(asked()).toBe(false);
  });

  it("keeps the edit and says so when the save fails, and can be sent again", async () => {
    failSave = true;
    await commit("start", "10:00 AM");
    await press("Save Mon");
    await settle(150);
    expect(alertText()).toBe("Couldn't save Mon. Try again.");
    expect(start().value).toBe("10:00 AM");
    failSave = false;
    await press("Save Mon");
    await settle(150);
    expect(saves).toBe(2);
    expect(alertText()).toBeUndefined();
    expect(start().value).toBe("10:00 AM");
    expect(find("Save Mon")).toBeUndefined();
  });

  it.each(["Escape", "the X"] as const)("asks before unsaved hours are lost, with %s", async (how) => {
    await commit("start", "10:00 AM");
    await close(how);
    expect(asked()).toBe(true);
  });

  it("asks before opening another section, and stays when told to keep editing", async () => {
    await commit("start", "10:00 AM");
    await press("Classes");
    expect(asked()).toBe(true);
    await press("Keep editing");
    expect(start().value).toBe("10:00 AM");
    await press("Classes");
    await press("Discard");
    expect(document.querySelector("input[aria-label='Mon segment 1 start']")).toBeNull();
  });
});
