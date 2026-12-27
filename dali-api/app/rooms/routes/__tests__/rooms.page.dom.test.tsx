// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoutesStub } from "react-router";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/read-only-roles.server", () => ({ readOnlyRoles: vi.fn() }));
vi.mock("~/calendar/lib/repeat-terms.server", () => ({ repeatTermOptions: vi.fn() }));

import RoomsPage from "../rooms";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

const asked: string[] = [];

async function open(at: string) {
  const Stub = createRoutesStub([
    {
      path: "/calendar/rooms",
      Component: RoomsPage as never,
      HydrateFallback: () => null,
      loader: () => ({
        rooms: [{ id: "r1", name: "Pod", description: null, capacity: 4 }],
        userId: "me",
        core: false,
        repeatTerms: [],
      }),
    },
  ]);
  renderDom(
    <ToastProvider>
      <DialogProvider>
        <Stub initialEntries={[at]} />
      </DialogProvider>
    </ToastProvider>,
  );
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
}
const askedDay = () => {
  const start = new Date(new URL(asked[0]!, "http://localhost").searchParams.get("start")!);
  return [start.getFullYear(), start.getMonth() + 1, start.getDate()];
};

beforeEach(() => {
  asked.length = 0;
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-16T17:00:00Z") });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(String(url));
      return Response.json({ items: [] });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the day in the Rooms address", () => {
  it.each(["2026-13-01", "2026-02-30", "soon"])("falls back to today for %s, which is no day", async (day) => {
    await open(`/calendar/rooms?date=${day}`);
    expect(document.body.textContent).toContain("Pod");
    expect(askedDay()).toEqual([2026, 12, 16]);
  });

  it("opens a real day", async () => {
    await open("/calendar/rooms?date=2026-12-30");
    expect(askedDay()).toEqual([2026, 12, 30]);
  });
});
