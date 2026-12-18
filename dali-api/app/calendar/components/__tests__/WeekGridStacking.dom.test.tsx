// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderDom } from "~/test-utils/render";

vi.mock("react-router", () => ({
  Link: "a",
  useFetcher: () => ({ state: "idle", data: undefined, submit: vi.fn(), Form: "form" }),
  useRevalidator: () => ({ revalidate: vi.fn(), state: "idle" }),
  useNavigate: () => vi.fn(),
}));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));

const { WeekGrid } = await import("~/calendar/components/WeekGrid");
const { Z } = await import("~/components/ui/z");

const days = [{ dayOfWeek: 1, num: 7, dateUtc: new Date(Date.UTC(2026, 11, 7)) }];

describe("WeekGrid stacking", () => {
  it("isolates its sticky layers so they can't paint over the mobile nav drawer", () => {
    const view = renderDom(createElement(WeekGrid, { days, eventsByDay: {}, stickyHeader: true }));
    const root = view.container.querySelector<HTMLElement>("[data-week-grid]")!;
    expect(root.classList.contains("isolate")).toBe(true);
    const raised = Array.from(root.querySelectorAll("*")).filter((el) => el.classList.contains(Z.takeover));
    expect(raised.length).toBeGreaterThan(0);
  });
});
