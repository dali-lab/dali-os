// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));
vi.mock("~/components/doc", () => ({
  DocEditor: () => createElement("div", null, "editor"),
  countWords: (c: unknown) => (c ? 1 : 0),
}));
vi.mock("~/components/collab/PresenceProvider", () => ({
  PresenceProvider: ({ children }: { children: React.ReactNode }) => children,
}));

import { ToastProvider } from "~/components/ui/toast";
import { AssignmentWorkArea, type AssignmentView } from "../AssignmentWorkArea";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

const assignment = (over: Partial<AssignmentView> = {}): AssignmentView => ({
  id: "a1",
  title: "Essay",
  dueAt: null,
  submissionType: "Complete",
  instructionsContent: null,
  ...over,
});

async function mount(a: AssignmentView, action?: () => Promise<unknown>) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => createElement(AssignmentWorkArea, { assignment: a, submission: null, canSubmit: true }),
      action,
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  const r = createRoot(container);
  root = r;
  await act(async () => r.render(createElement(ToastProvider, null, createElement(Stub, { initialEntries: ["/"] }))));
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
  document.body.innerHTML = "";
});

const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent?.includes(label));

describe("AssignmentWorkArea", () => {
  it("says there are no instructions instead of hiding the section", async () => {
    await mount(assignment());
    expect(text()).toContain("No instructions yet.");
  });

  it("renders instructions when there are some", async () => {
    await mount(assignment({ instructionsContent: [{ type: "paragraph" }] }));
    expect(text()).not.toContain("No instructions yet.");
    expect(text()).toContain("editor");
  });

  it("confirms a successful submission with a toast", async () => {
    const action = vi.fn(async () => ({ ok: true }));
    await mount(assignment(), action);
    await act(async () => button("Mark complete")!.click());
    await act(async () => {});
    expect(action).toHaveBeenCalledTimes(1);
    expect(text()).toContain("Marked complete");
  });

  it("shows no toast when the submission fails", async () => {
    const action = vi.fn(async () => Response.json({ error: "Not enrolled." }, { status: 403 }));
    await mount(assignment({ submissionType: "Link" }), action);
    const input = document.body.querySelector<HTMLInputElement>('input[type="url"]')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "https://example.com");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Submit")!.click());
    await act(async () => {});
    expect(text()).toContain("Not enrolled.");
    expect(document.body.querySelector('[role="status"]')?.textContent ?? "").not.toContain("Submitted");
  });

  it("offers a file upload button with the size limit", async () => {
    await mount(assignment({ submissionType: "File" }));
    expect(button("Attach a file")).toBeTruthy();
    expect(text()).toMatch(/Up to \d+ MB per file/);
  });

  it("writes copy without em dashes", async () => {
    await mount(assignment({ submissionType: "Mixed", dueAt: "2020-01-01T00:00:00Z" }));
    expect(text()).not.toContain("—");
  });
});
