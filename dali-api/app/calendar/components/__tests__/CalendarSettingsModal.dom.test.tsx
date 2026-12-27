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
const asked = () => [...document.querySelectorAll("button")].some((b) => b.textContent === "Discard");

beforeEach(async () => {
  week = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dayOfWeek: d, segments: d >= 1 && d <= 5 ? [segment] : [] }));
  saves = 0;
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
