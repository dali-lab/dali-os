// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("~/components/AttendeeScanner", () => ({
  AttendeeScanner: () => createElement("div", { "data-testid": "scanner" }),
}));

const { AttendanceDrawer } = await import("./AttendanceDrawer");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROWS = [
  { userId: "b", name: "Bo Diddley", present: false },
  { userId: "a", name: "Ada Lovelace", present: true },
];

let container: HTMLDivElement;
let root: Root;
let onToggle: Mock<(userId: string, next: boolean) => void>;
let onClose: Mock<() => void>;

function mount(over: Partial<Parameters<typeof AttendanceDrawer>[0]> = {}) {
  onToggle = vi.fn();
  onClose = vi.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(AttendanceDrawer, {
        rows: ROWS,
        canMark: true,
        meetingId: "m1",
        onToggle,
        onMarkScanned: vi.fn(),
        onClose,
        ...over,
      }),
    ),
  );
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const boxes = () => [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];

describe("AttendanceDrawer", () => {
  it("shows the tally, a presence segment per person, and name-sorted rows", () => {
    mount();
    expect(container.textContent).toContain("1");
    expect(container.textContent).toContain("/ 2 here");
    expect([...container.querySelectorAll('[aria-hidden] > span, [aria-hidden] span')].length).toBeGreaterThanOrEqual(2);
    const names = [...container.querySelectorAll("li")].map((li) => li.textContent);
    expect(names[0]).toContain("Ada");
    expect(names[1]).toContain("Bo");
  });

  it("marks through the checkbox rows", () => {
    mount();
    act(() => boxes()[1].click());
    expect(onToggle).toHaveBeenCalledWith("b", true);
  });

  it("disables marking for a viewer who cannot", () => {
    mount({ canMark: false });
    expect(boxes().every((b) => b.disabled)).toBe(true);
    expect(container.textContent).toContain("Only the organizer or a project editor can mark attendance.");
  });

  it("offers the scanner only when the viewer can scan, and closes", () => {
    mount({ canScan: true });
    const scan = container.querySelector<HTMLButtonElement>('[aria-label="Scan passes"]')!;
    act(() => scan.click());
    expect(container.querySelector("[data-testid=scanner]")).not.toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Close attendance"]')!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows the check-in QR behind its button when provided", () => {
    mount({ checkInQrSvg: "<svg data-testid='qr'></svg>" });
    expect(container.querySelector("[data-testid=qr]")).toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="Show check-in QR"]')!.click());
    expect(container.querySelector("[data-testid=qr]")).not.toBeNull();
  });
});
