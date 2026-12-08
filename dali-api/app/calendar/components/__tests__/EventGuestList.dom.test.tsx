// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EventGuestList } from "../WeekGrid";
import type { EventAttendeeDTO } from "~/calendar/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const GUESTS: EventAttendeeDTO[] = [
  { name: "Ada Lovelace", status: "Accepted", organizer: true },
  { name: "Bo Diddley", status: "Declined" },
  { name: "Cy Twombly", status: "Pending" },
  { name: "Di Prima", status: "Tentative", optional: true },
];

let container: HTMLDivElement;
let root: Root;

function mount(attendees: EventAttendeeDTO[] = GUESTS) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(EventGuestList, { attendees })));
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const toggle = () => container.querySelector<HTMLButtonElement>("[aria-expanded]")!;

describe("EventGuestList", () => {
  it("collapses to an avatar stack with the count and who's going", () => {
    mount();
    expect(toggle().textContent).toContain("4 guests");
    expect(toggle().textContent).toContain("1 going");
    expect(container.querySelectorAll("li")).toHaveLength(0);
  });

  it("expands to one row per guest with a color-coded status icon, not text", () => {
    mount();
    act(() => toggle().click());
    const rows = [...container.querySelectorAll("li")];
    expect(rows).toHaveLength(4);
    const iconLabels = rows.map(
      (r) => r.querySelector('[role="img"]')?.getAttribute("aria-label"),
    );
    expect(iconLabels).toEqual(["going", "can't go", "awaiting", "maybe"]);
    const iconClass = (r: Element) => r.querySelector('[role="img"] svg')?.getAttribute("class") ?? "";
    expect(iconClass(rows[0])).toContain("text-os-green");
    expect(iconClass(rows[1])).toContain("text-os-red");
    expect(iconClass(rows[2])).toContain("text-os-muted");
    expect(iconClass(rows[3])).toContain("text-os-amber");
    expect(rows[0].textContent).toContain("organizer");
    expect(rows.some((r) => r.textContent?.includes("going"))).toBe(false);
  });

  it("strikes through a declined guest and tags optional ones", () => {
    mount();
    act(() => toggle().click());
    const rows = [...container.querySelectorAll("li")];
    expect(rows[1].querySelector(".line-through")).not.toBeNull();
    expect(rows[3].textContent).toContain("optional");
  });
});
