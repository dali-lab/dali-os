// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("react-router", () => ({ Link: () => null }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn() }) }));
vi.mock("~/hiring/components/InterviewSlotPicker", () => ({
  InterviewSlotPicker: ({ groups, onSelect }: { groups: { slots: { id: string }[] }[]; onSelect: (s: { id: string }) => void }) =>
    createElement(
      "div",
      { "data-testid": "picker", onClick: () => onSelect(groups[0].slots[0]) },
      `${groups.reduce((n, g) => n + g.slots.length, 0)} slots`,
    ),
}));

const { InvitedToInterviewView } = await import("~/hiring/components/ApplicationTracker");

const domainApp = { id: "da1", domainId: "dev", domainName: "Developer", status: "InvitedToInterview" } as any;

let root: Root;
let host: HTMLDivElement;
const fetchMock = vi.fn();

async function mount() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(InvitedToInterviewView, {
        domainApp,
        cycleId: "cycle1",
        cycleName: "Fall 2026",
        viewerTimeZone: "America/New_York",
        onBooked: () => {},
      }),
    );
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const slotsResponse = (slots: unknown[], mode: string | null = "in-person") => ({
  ok: true,
  status: 200,
  headers: new Headers(mode ? { "X-Interview-Mode": mode } : {}),
  json: async () => slots,
});
const SLOT = { startTime: "2030-04-15T13:00:00.000Z", endTime: "2030-04-15T13:30:00.000Z" };
const buttonNamed = (name: string) =>
  Array.from(host.querySelectorAll("button")).find((b) => b.textContent === name) as HTMLButtonElement | undefined;

describe("InvitedToInterviewView", () => {
  it("lists the slots the API returns, letting the server pick the mode", async () => {
    fetchMock.mockResolvedValue(slotsResponse([SLOT]));
    await mount();
    expect(host.querySelector("[data-testid=picker]")?.textContent).toBe("1 slots");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/hiring/cycles/cycle1/available-slots?domainId=dev");
  });

  it("says no times are open yet when the API returns none", async () => {
    fetchMock.mockResolvedValue(slotsResponse([]));
    await mount();
    expect(host.textContent).toContain("No interview times are open yet");
    expect(host.textContent).not.toContain("—");
  });

  it("does not pass a failed request off as an empty slot list, and retries", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403, headers: new Headers(), json: async () => ({ error: "Forbidden" }) });
    await mount();
    expect(host.textContent).toContain("Interview times couldn't be loaded");
    expect(host.textContent).not.toContain("No interview times are open yet");

    fetchMock.mockResolvedValueOnce(slotsResponse([SLOT]));
    await act(async () => buttonNamed("Try again")!.click());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(host.querySelector("[data-testid=picker]")?.textContent).toBe("1 slots");
  });

  it("shows a network failure as an error, not an empty list", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await mount();
    expect(host.textContent).toContain("Interview times couldn't be loaded");
  });

  it("offers an online interview to in-person rounds only", async () => {
    fetchMock.mockResolvedValue(slotsResponse([SLOT], "in-person"));
    await mount();
    expect(host.textContent).toContain("Can't attend in person?");
  });

  it("books the picked time without sending a mode", async () => {
    fetchMock.mockResolvedValueOnce(slotsResponse([SLOT]));
    await mount();
    await act(async () => (host.querySelector("[data-testid=picker]") as HTMLElement).click());
    fetchMock.mockResolvedValueOnce({ ok: true, status: 201, json: async () => ({}) });
    await act(async () => buttonNamed("Confirm time")!.click());

    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("/api/hiring/domain-applications/da1/schedule-interview");
    expect(JSON.parse(init.body)).toEqual({ startTime: SLOT.startTime });
  });

  it("tells an online round's applicants they'll get a link", async () => {
    fetchMock.mockResolvedValue(slotsResponse([SLOT], "online"));
    await mount();
    expect(host.textContent).not.toContain("Can't attend in person?");
    expect(host.textContent).toContain("This interview is online");
  });
});
