// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { CantMakeItButton } from "./CantMakeItButton";
import { PendingRequestRow } from "./PendingRequestRow";
import { excuseErrorMessage } from "./excuse-requests";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const revalidate = vi.fn();
vi.mock("react-router", async (orig) => ({
  ...(await orig<typeof import("react-router")>()),
  useRevalidator: () => ({ revalidate, state: "idle" }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const START = "2026-10-06T23:00:00.000Z";
let root: Root | null = null;
let host: HTMLElement | null = null;
const fetchMock = vi.fn();

function render(el: ReactElement) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(ToastProvider, null, createElement(DialogProvider, null, el))));
}

const flush = () => act(async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
});

function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
  if (!found) throw new Error(`No button ${name}: ${document.body.textContent}`);
  return found as HTMLButtonElement;
}

async function click(name: string) {
  await act(async () => button(name).click());
  await flush();
}

function type(text: string) {
  const area = document.querySelector("textarea")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    setter.call(area, text);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const reply = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

const posted = (i = 0) => ({ url: fetchMock.mock.calls[i]![0], body: JSON.parse(fetchMock.mock.calls[i]![1].body) });

beforeEach(() => {
  fetchMock.mockReset();
  revalidate.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("CantMakeItButton", () => {
  const props = { meetingId: "m1", occurrenceStart: START, meetingTitle: "Prod Tales", request: null };

  it("asks for a reason, sends it, and shows the pending request", async () => {
    const onChanged = vi.fn();
    render(createElement(CantMakeItButton, { ...props, onChanged }));
    await click("Can’t make it");
    expect(document.body.textContent).toContain("Can’t make it to Prod Tales?");
    expect(document.body.textContent).toContain("The organizer decides whether you’re excused. Everyone invited can see your reason.");

    await click("Send");
    expect(document.body.textContent).toContain("Add a reason.");
    expect(fetchMock).not.toHaveBeenCalled();

    reply(200, { ok: true, request: { id: "r1", userId: "ava", name: "Ava", reason: "Exam at 7", state: "Pending" } });
    type("  Exam at 7 ");
    await click("Send");

    expect(posted()).toEqual({
      url: "/api/scheduled-meetings/m1/requests",
      body: { intent: "create", occurrenceStart: START, reason: "Exam at 7" },
    });
    expect(onChanged).toHaveBeenCalledWith({ id: "r1", reason: "Exam at 7", state: "Pending" });
    expect(revalidate).toHaveBeenCalled();
    expect(document.body.textContent).toContain("Can’t make it · pending");
    expect(document.body.textContent).toContain("“Exam at 7”");
  });

  it("withdraws a pending request", async () => {
    reply(200, { ok: true, request: { id: "r1", userId: "ava", name: "Ava", reason: "Exam", state: "Withdrawn" } });
    render(createElement(CantMakeItButton, { ...props, request: { id: "r1", reason: "Exam", state: "Pending" } }));
    await click("Withdraw");
    expect(posted()).toEqual({ url: "/api/scheduled-meetings/m1/requests", body: { intent: "withdraw", requestId: "r1" } });
    expect(button("Can’t make it")).toBeTruthy();
  });

  it("shows the server's refusal and keeps the button", async () => {
    reply(400, { error: "This meeting has already started." });
    render(createElement(CantMakeItButton, props));
    await click("Can’t make it");
    type("Exam");
    await click("Send");
    expect(document.body.textContent).toContain("This meeting has already started.");
    expect(button("Can’t make it")).toBeTruthy();
  });

  it("shows Excused once approved and a note after a decline", () => {
    render(createElement(CantMakeItButton, { ...props, request: { id: "r1", reason: "Exam", state: "Approved" } }));
    expect(document.body.textContent).toBe("Excused");
    act(() => root!.unmount());
    render(createElement(CantMakeItButton, { ...props, request: { id: "r1", reason: "Exam", state: "Declined" } }));
    expect(document.body.textContent).toContain("The organizer declined your last request.");
    expect(button("Can’t make it")).toBeTruthy();
  });
});

describe("PendingRequestRow", () => {
  const request = { id: "r1", name: "Priya Nair", reason: "Exam at 3" };

  it("shows who and why, and excuses them", async () => {
    const onDecided = vi.fn();
    reply(200, { ok: true, request: { ...request, userId: "p", state: "Approved" } });
    render(createElement(PendingRequestRow, { meetingId: "m1", request, onDecided }));
    expect(document.body.textContent).toContain("Priya Nair can’t make it");
    expect(document.body.textContent).toContain("“Exam at 3”");
    await click("Excuse");
    expect(posted()).toEqual({ url: "/api/scheduled-meetings/m1/requests/r1/decision", body: { decision: "approve" } });
    expect(onDecided).toHaveBeenCalledWith("r1", "approve");
  });

  it("declines before the start without asking", async () => {
    reply(200, { ok: true, request: { ...request, userId: "p", state: "Declined" } });
    render(createElement(PendingRequestRow, { meetingId: "m1", request }));
    await click("Decline");
    expect(posted().body).toEqual({ decision: "decline" });
  });

  it("asks first when declining after the start, and sends nothing if cancelled", async () => {
    render(createElement(PendingRequestRow, { meetingId: "m1", request, started: true }));
    await click("Decline");
    expect(document.body.textContent).toContain("The meeting has started, so they’ll be marked absent.");
    await click("Cancel");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("tells the organizer when changes have closed", async () => {
    reply(403, { error: "change_window_closed", endsAt: "2026-10-14T16:00:00.000Z" });
    render(createElement(PendingRequestRow, { meetingId: "m1", request }));
    await click("Excuse");
    expect(document.body.textContent).toContain("Changes closed Oct 14. Core can still change this.");
  });
});

describe("excuseErrorMessage", () => {
  it("names decided and withdrawn requests and hides server errors", () => {
    expect(excuseErrorMessage(409, { error: "already_decided", state: "Approved" })).toBe("This request was already decided.");
    expect(excuseErrorMessage(409, { error: "already_decided", state: "Withdrawn" })).toBe("This request was withdrawn.");
    expect(excuseErrorMessage(500, { error: "boom" })).toBe("Couldn’t save. Try again.");
    expect(excuseErrorMessage(400, null)).toBe("Couldn’t save. Try again.");
  });
});
