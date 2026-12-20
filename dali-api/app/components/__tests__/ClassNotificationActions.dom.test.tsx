// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { ClassNotificationActions, hasClassActions } from "~/components/ClassNotificationActions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | undefined;
let root: Root | undefined;
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  const r = root;
  if (r) act(() => r.unmount());
  root = undefined;
  container?.remove();
  vi.unstubAllGlobals();
});

async function mount(notification: Parameters<typeof ClassNotificationActions>[0]["notification"], onDone = vi.fn()) {
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(ClassNotificationActions, { notification, onDone }), loader: () => null },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root!.render(createElement(ToastProvider, null, createElement(Stub, { initialEntries: ["/"] }))));
  await act(async () => {});
  return onDone;
}

const button = (text: string) =>
  Array.from(container!.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.trim() === text);
const respond = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

describe("hasClassActions", () => {
  it("needs the matching record on each class event", () => {
    expect(hasClassActions({ id: "n", eventType: "class.schedule_changed", memberClassId: "c" })).toBe(true);
    expect(hasClassActions({ id: "n", eventType: "class.schedule_changed", memberClassId: null })).toBe(false);
    expect(hasClassActions({ id: "n", eventType: "class.add_reminder", termId: "t" })).toBe(true);
    expect(hasClassActions({ id: "n", eventType: "class.add_reminder", termId: null })).toBe(false);
    expect(hasClassActions({ id: "n", eventType: "task.assigned", memberClassId: "c", termId: "t" })).toBe(false);
  });
});

describe("ClassNotificationActions", () => {
  const change = { id: "n1", eventType: "class.schedule_changed", memberClassId: "c1" };
  const reminder = { id: "n2", eventType: "class.add_reminder", termId: "t1" };

  it("updates the class through the notification and confirms it", async () => {
    respond(200, { ok: true, summary: "Updated. Every meeting is now in Kemeny 105." });
    const onDone = await mount(change);
    await act(async () => button("Update calendar")!.click());
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/notifications/n1/class-action",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "update" }) }),
    );
    expect(onDone).toHaveBeenCalled();
    expect(document.body.textContent).toContain("Updated. Every meeting is now in Kemeny 105.");
  });

  it("keeps the member's version", async () => {
    respond(200, { ok: true, summary: "Kept your version." });
    await mount(change);
    await act(async () => button("Keep mine")!.click());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ action: "keep" });
  });

  it("stops this term's reminders from the reminder card", async () => {
    respond(200, { ok: true, summary: "Got it." });
    await mount(reminder);
    expect(button("Update calendar")).toBeUndefined();
    await act(async () => button("Not taking classes this term")!.click());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ action: "not-taking" });
  });

  it("says why it failed and lets the member try again", async () => {
    respond(400, { error: "That class is no longer on your calendar." });
    const onDone = await mount(change);
    await act(async () => button("Update calendar")!.click());
    await act(async () => {});
    expect(onDone).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("That class is no longer on your calendar.");
    expect(button("Update calendar")!.disabled).toBe(false);
  });
});
