// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { renderDom } from "~/test-utils/render";
import type { LoaderData } from "~/calendar/lib/types";

const router = vi.hoisted(() => ({ search: "", revalidate: vi.fn() }));
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useSearchParams: () => [new URLSearchParams(router.search), vi.fn()],
  useRevalidator: () => ({ revalidate: router.revalidate, state: "idle" }),
}));
vi.mock("~/calendar/lib/calendar-loader.server", () => ({ loadCalendarData: vi.fn() }));
vi.mock("~/calendar/lib/calendar-actions.server", () => ({ submitCalendarAction: vi.fn() }));

const { useRecentreLoadedWindow } = await import("~/calendar/routes/calendar");
const { fetchWindow, parseAnchor } = await import("~/calendar/lib/view-window");

const NY = "America/New_York";
const loadedAt = (anchor: string) =>
  ({
    timezone: NY,
    fetchStartIso: fetchWindow(NY, parseAnchor(anchor)).start.toISOString(),
    fetchEndIso: fetchWindow(NY, parseAnchor(anchor)).end.toISOString(),
  }) as LoaderData;

function Probe({ d }: { d: LoaderData }) {
  useRecentreLoadedWindow(d);
  return null;
}

function mount(search: string, data: LoaderData) {
  router.search = search;
  return renderDom(createElement(Probe, { d: data }));
}

beforeEach(() => {
  vi.useFakeTimers();
  router.revalidate.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("useRecentreLoadedWindow", () => {
  it("does nothing while the data is centred on the anchor", () => {
    mount("?anchor=2026-09-16", loadedAt("2026-09-16"));
    act(() => vi.advanceTimersByTime(5000));
    expect(router.revalidate).not.toHaveBeenCalled();
  });

  it("re-reads once, after a pause, when paging moved the anchor off the loaded window's centre", () => {
    mount("?anchor=2026-10-14", loadedAt("2026-09-16"));
    act(() => vi.advanceTimersByTime(100));
    expect(router.revalidate).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(router.revalidate).toHaveBeenCalledTimes(1);
  });

  it("does not keep re-reading when the reload comes back with the same window", () => {
    const view = mount("?anchor=2026-10-14", loadedAt("2026-09-16"));
    act(() => vi.advanceTimersByTime(1000));
    view.rerender(createElement(Probe, { d: { ...loadedAt("2026-09-16") } }));
    act(() => vi.advanceTimersByTime(5000));
    expect(router.revalidate).toHaveBeenCalledTimes(1);
  });
});
