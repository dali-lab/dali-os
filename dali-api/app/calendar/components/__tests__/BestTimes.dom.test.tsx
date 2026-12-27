// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { BestTimes } from "../BestTimes";
import { WhoIsFree, type PeopleAt } from "../WhoIsFree";

const start = Date.parse("2026-12-16T19:00:00Z");
const slot = (freeCount: number) => ({ startMs: start, endMs: start + 1_800_000, freeCount });
const click = (el: Element) => act(() => (el as HTMLElement).click());
const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;

beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));

describe("BestTimes", () => {
  const show = (over: Partial<ComponentProps<typeof BestTimes>> = {}) =>
    renderDom(
      <BestTimes
        slots={[slot(22)]}
        knownCount={22}
        unknownCount={0}
        ready
        minutes={30}
        onMinutesChange={() => {}}
        timezone="America/New_York"
        onPoint={() => {}}
        namesFor={() => ({ available: [], busy: ["Ada", "Bo"], outsideHours: [], unknown: ["Di"] })}
        {...over}
      />,
    ).container;
  const time = () => document.querySelector<HTMLElement>("button[aria-pressed]")!;

  it.each([
    ["everyone is free", 22, 0, "All free"],
    ["someone's calendar can't be read", 22, 2, "22 free"],
    ["some can't come", 11, 2, "11 can't"],
  ])("says so when %s", (_, freeCount, unknownCount, label) => {
    show({ slots: [slot(freeCount)], unknownCount });
    expect(time().textContent).toBe(`Wed 2:00 PM${label}`);
    expect(!!time().querySelector("[data-meaning=done]")).toBe(label === "All free");
  });

  it("marks the picked time and hands back the one clicked", () => {
    const onPick = vi.fn();
    show({ onPick, pickedStartMs: start });
    expect(time().getAttribute("aria-pressed")).toBe("true");
    click(time());
    expect(onPick).toHaveBeenCalledWith(slot(22));
  });

  it("points at its time on the grid and names who can't come, on focus", () => {
    const onPoint = vi.fn();
    show({ onPoint });
    act(() => time().focus());
    expect(onPoint).toHaveBeenLastCalledWith(start);
    expect(document.querySelector("[role=tooltip]")!.textContent).toBe("Wed 2:00 – 2:30 PM0/2 freeBusyAda, BoNo calendarDi");
    act(() => time().blur());
    expect(onPoint).toHaveBeenLastCalledWith(null);
  });

  it("offers next week when nothing is open", () => {
    const onNextWeek = vi.fn();
    expect(show({ slots: [], onNextWeek }).textContent).toContain("No open times this week.");
    click(button("Next week"));
    expect(onNextWeek).toHaveBeenCalledOnce();
  });

  it("asks for a linked calendar when there is none, but not while loading", () => {
    expect(show({ slots: [], knownCount: 0 }).textContent).toContain("Add someone with a linked calendar");
    expect(show({ slots: [], knownCount: 0, ready: false }).textContent).not.toContain("Add someone");
  });
});

describe("WhoIsFree", () => {
  const crowd = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, name: `${prefix} ${i}` }));
  const none: PeopleAt = { available: [], busy: [], outsideHours: [], unknown: [] };
  const show = (people: Partial<PeopleAt>, picked = true, onPoint = vi.fn()) =>
    renderDom(<WhoIsFree people={{ ...none, ...people }} picked={picked} pointedId={null} onPoint={onPoint} />).container;

  it("names everyone in a small group", () => {
    const el = show({ available: crowd("Free", 6), busy: crowd("Busy", 1), unknown: crowd("Quiet", 1) });
    expect(el.textContent).toContain("Busy, 1Busy 0No linked calendar, 1Quiet 0Free, 6Free 0");
    expect(button("Show everyone")).toBeUndefined();
  });

  it("names only who can't come in a big group, until asked for everyone", () => {
    const el = show({ available: crowd("Free", 15), busy: crowd("Busy", 4), outsideHours: crowd("Off", 3), unknown: crowd("Quiet", 2) });
    expect(el.textContent).toBe("15 of 22 freeBusy 0Busy 1Busy 2Busy 3Off 0+22 with no linked calendarShow everyone");
    click(button("Show everyone"));
    expect(el.textContent).toContain("Free 14");
    expect(el.textContent).toContain("Outside working hours, 3");
    expect(button("Show fewer").getAttribute("aria-expanded")).toBe("true");
  });

  it("counts a big group before a time is picked, without calling anyone free", () => {
    const el = show({ available: crowd("A", 22), unknown: crowd("Quiet", 2) }, false);
    expect(el.textContent).toBe("24 people, 2 with no linked calendarShow everyone");
    click(button("Show everyone"));
    expect(el.textContent).not.toContain("Free");
  });

  it("shows one person's own free time, but not someone whose calendar can't be read", () => {
    const onPoint = vi.fn();
    show({ available: crowd("Free", 1), unknown: crowd("Quiet", 1) }, true, onPoint);
    act(() => button("Free 0").focus());
    expect(onPoint).toHaveBeenLastCalledWith("Free0");
    expect(button("Quiet 0")).toBeUndefined();
  });
});
