// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

process.env.TZ = "America/Los_Angeles";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/components/RsvpButtons", () => ({ notifyTasksChanged: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

import { ProjectWorkList } from "~/components/ProjectWorkList";

const item = {
  id: "p1",
  title: "Send the SOW",
  projectId: "proj",
  projectName: "Atlas",
  status: "Todo" as const,
  dueAt: "2026-12-26T00:00:00.000Z",
  activityAt: "2026-12-20T10:00:00.000Z",
  link: "/projects/proj?side=task:p1",
};

let host: HTMLDivElement;
let root: Root;
const onDone = vi.fn();

async function show() {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <ProjectWorkList rows={[{ item, pings: ["n1", "n2"], done: false }]} onDone={onDone} onReopened={vi.fn()} />
      </MemoryRouter>,
    ),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ProjectWorkList", () => {
  it("shows the stored due day, and not overdue, on the evening before it on a west coast device", async () => {
    vi.setSystemTime(new Date("2026-12-26T02:00:00Z"));
    await show();
    expect(host.querySelector("h2")?.textContent).toBe("Next 7 days");
    expect(host.textContent).toContain("Sat, Dec 26");
  });

  it("hands over the assignment pings it read when a task is done", async () => {
    const fetchMock = vi.fn(async (_url: string) => Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await show();
    await act(async () => host.querySelector<HTMLButtonElement>('[role="checkbox"]')!.click());
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/tasks/p1/move",
      "/api/notifications/n1/read",
      "/api/notifications/n2/read",
    ]);
    expect(onDone).toHaveBeenCalledWith({ ...item, canReopen: true }, ["n1", "n2"]);
  });
});
