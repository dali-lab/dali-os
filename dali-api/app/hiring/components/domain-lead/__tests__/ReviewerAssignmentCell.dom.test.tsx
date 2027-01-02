// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { createRoutesStub } from "react-router";
import { renderDom } from "~/test-utils/render";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { ReviewerAssignmentCell } from "../ReviewerAssignmentCell";
import type { CycleReviewerRow } from "../table-shared";

const now = new Date("2026-11-01T00:00:00.000Z");
const cycleReviewers: CycleReviewerRow[] = [
  {
    id: "cr1",
    createdAt: now,
    updatedAt: now,
    userId: "u9",
    applicationCycleId: "c1",
    domainId: "d1",
    user: { id: "u9", daliEmail: null, firstName: "Grace", lastName: "Hopper", photoUrl: "https://img.test/grace.png" },
  },
];

type Reviews = Parameters<typeof ReviewerAssignmentCell>[0]["reviews"];

afterEach(() => vi.unstubAllGlobals());

function mount(editable: boolean, reviews: Reviews = []) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <ReviewerAssignmentCell domainApplicationId="da1" reviews={reviews} cycleReviewers={cycleReviewers} editable={editable} />
      ),
    },
  ]);
  return renderDom(
    <ToastProvider>
      <DialogProvider>
        <Stub />
      </DialogProvider>
    </ToastProvider>,
  );
}

describe("ReviewerAssignmentCell", () => {
  it("offers an add control when editable", () => {
    const { container } = mount(true);
    expect(container.querySelectorAll("button").length).toBeGreaterThan(0);
  });

  it("has no controls when read-only", () => {
    const { container } = mount(false);
    expect(container.querySelectorAll("button").length).toBe(0);
    expect(container.textContent).toBe("No reviewers");
  });

  const assigned = [
    { id: "r1", cycleReviewerId: "cr1", isActive: true, submittedAt: null, cycleReviewer: cycleReviewers[0] },
  ] as unknown as Reviews;
  const press = (el: Element, key: string) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    act(() => void el.dispatchEvent(event));
    return event.defaultPrevented;
  };

  it("leaves Enter on the remove button to the button", () => {
    const { container } = mount(true, assigned);
    const remove = container.querySelector('[aria-label="Remove reviewer"]')!;
    expect(press(remove, "Enter")).toBe(false);
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(press(container.querySelector("[role=button]")!, "Enter")).toBe(true);
  });

  it("says so when adding a reviewer can't reach the server", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = mount(true);
    const click = (el: HTMLElement) => act(async () => el.click());
    const button = (label: string) =>
      [...container.querySelectorAll<HTMLElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent)?.includes(label))!;
    await click(container.querySelector("button")!);
    await click(button("Select"));
    const grace = [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent?.includes("Grace"))!;
    expect(grace.querySelector("img")?.getAttribute("src")).toContain("grace.png");
    await click(grace);
    await click([...container.querySelectorAll<HTMLElement>("button")].find((b) => ["Add", "Save"].includes(b.textContent ?? ""))!);
    expect(document.body.textContent).toContain("Couldn't reach the server.");
  });
});
