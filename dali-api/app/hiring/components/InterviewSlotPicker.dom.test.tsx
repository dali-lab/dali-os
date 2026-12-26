// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { click, getButton, renderDom } from "~/test-utils/render";
import { InterviewSlotPicker, type DateGroup } from "./InterviewSlotPicker";

const mon = "Monday, January 6";
const groups: DateGroup[] = [
  { date: mon, slots: [{ id: "s0", date: mon, time: "9:00 AM" }, { id: "s1", date: mon, time: "10:00 AM" }] },
  { date: "Tuesday, January 7", slots: [{ id: "s2", date: "Tuesday, January 7", time: "2:00 PM" }] },
];

it("lists each day's times under its own heading", () => {
  const { container } = renderDom(<InterviewSlotPicker groups={groups} onSelect={() => {}} />);
  expect([...container.querySelectorAll("[role=group]")].map((g) => [g.querySelector("h3")!.textContent, g.querySelectorAll("button").length])).toEqual([
    [mon, 2],
    ["Tuesday, January 7", 1],
  ]);
});

it("says which time is picked and hands back the one pressed, without submitting a form around it", () => {
  const onSelect = vi.fn();
  const submitted = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
  const { container } = renderDom(<form onSubmit={submitted}><InterviewSlotPicker groups={groups} selectedSlotId="s1" onSelect={onSelect} /></form>);
  expect([...container.querySelectorAll("[aria-pressed=true]")].map((b) => b.textContent)).toEqual(["10:00 AM"]);
  click(getButton(container, "2:00 PM"));
  expect(onSelect).toHaveBeenCalledWith(groups[1].slots[0]);
  expect(submitted).not.toHaveBeenCalled();
});

it("shows nothing when no times are open", () => {
  expect(renderDom(<InterviewSlotPicker groups={[]} onSelect={() => {}} />).container.innerHTML).toBe("");
});
