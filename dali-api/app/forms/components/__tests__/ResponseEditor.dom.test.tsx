// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/components/ui/floating", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/ui/floating")>()),
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
}));

import { ResponseEditFields, ResponseEditFooter, useResponseEditor } from "~/forms/components/ResponseEditor";
import { DialogProvider } from "~/components/ui/dialog";
import type { Question } from "~/types";

const OPTIONS = [
  { value: "itc", label: "ITC Faculty-student engagement tool" },
  { value: "evergreen", label: "Evergreen" },
  { value: "sw", label: "SimpleWaiver" },
];
const ref = (key: string): Question => ({
  key,
  type: "reference",
  required: true,
  data: { label: key, referenceSource: "projects:active-in-term", referenceOptions: OPTIONS },
});
const why = (key: string): Question => ({ key, type: "textarea", required: true, data: { label: `Why ${key}` } });
const QUESTIONS: Question[] = [
  { key: "learn", type: "text", required: true, data: { label: "What do you want to learn?" } },
  { key: "pb1", type: "pageBreak", required: false, data: { label: "Project Selection" } },
  ref("p1"), why("p1a"), ref("p2"), why("p2a"), ref("p3"), why("p3a"),
  { key: "pb2", type: "pageBreak", required: false, data: { label: "Preferences" } },
  { key: "with", type: "text", required: false, data: { label: "Anyone you'd like to work with?" } },
];
const ANSWERS = { learn: "Product", p1: "itc", p1a: "ITC why", p2: "evergreen", p2a: "Evergreen why", p3: "sw", p3a: "SW why", with: "n/a" };
const DATA = {
  submissionId: "s1",
  respondent: "Bruno Rodriguez Trejo",
  form: { name: "Project Bids Form 27W", questions: QUESTIONS },
  versionNumber: 4,
  answers: ANSWERS,
  blocks: [
    { choiceKey: "p1", followUpKeys: ["p1a"] },
    { choiceKey: "p2", followUpKeys: ["p2a"] },
    { choiceKey: "p3", followUpKeys: ["p3a"] },
  ],
  baseUpdatedAt: "2026-12-07T10:00:00.000Z",
  edited: null,
};

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();
const onClose = vi.fn();
const onSaved = vi.fn();

function reply(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

function Harness({ active = true }: { active?: boolean }) {
  const editor = useResponseEditor({ submissionId: "s1", active, onSaved });
  return createElement("div", null, createElement(ResponseEditFields, { editor }), createElement(ResponseEditFooter, { editor, onCancel: onClose }));
}

async function render(data: unknown = DATA) {
  fetchMock.mockImplementationOnce(() => reply(200, data));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(DialogProvider, null, createElement(Harness)));
  });
}

const button = (label: string) =>
  ([...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label || b.textContent === label) ?? null) as HTMLButtonElement | null;
const ranks = () => [...container.querySelectorAll("[data-rank-card]")].map((li) => li.querySelector("button[aria-expanded] span")?.textContent);
const click = (el: Element | null) => act(async () => (el as HTMLElement).click());
const sentBody = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body);

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  onClose.mockReset();
  onSaved.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("ResponseEditor", () => {
  it("shows the ranked choices as cards with the rest of the response below", async () => {
    await render();
    expect(ranks()).toEqual(["ITC Faculty-student engagement tool", "Evergreen", "SimpleWaiver"]);
    expect(container.textContent).toContain("Anyone you'd like to work with?");
    expect(container.textContent).not.toContain("Why p1a");
    expect(button("Save")!.disabled).toBe(true);
  });

  it("moves a whole project with its answers and saves only what changed", async () => {
    await render();
    await click(button("Move ITC Faculty-student engagement tool down"));
    await click(button("Move ITC Faculty-student engagement tool down"));
    expect(ranks()).toEqual(["Evergreen", "SimpleWaiver", "ITC Faculty-student engagement tool"]);

    fetchMock.mockImplementationOnce(() => reply(200, { ok: true, updatedAt: "2026-12-07T11:00:00.000Z" }));
    await click(button("Save"));
    expect(fetchMock.mock.calls.at(-1)![0]).toBe("/api/forms/responses/s1/edit");
    expect(sentBody()).toEqual({
      baseUpdatedAt: DATA.baseUpdatedAt,
      changes: { p1: "evergreen", p1a: "Evergreen why", p2: "sw", p2a: "SW why", p3: "itc", p3a: "ITC why" },
    });
    expect(onSaved).toHaveBeenCalled();
  });

  it("opens a project to edit its answers, which stay with it when it moves", async () => {
    await render();
    await click(container.querySelector("[data-rank-card='2'] button[aria-expanded]"));
    const textarea = container.querySelector("[data-rank-card='2'] textarea") as HTMLTextAreaElement;
    expect(textarea.value).toBe("Evergreen why");
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "Updated why");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Move Evergreen up"));
    fetchMock.mockImplementationOnce(() => reply(200, { ok: true }));
    await click(button("Save"));
    expect(sentBody().changes).toEqual({ p1: "evergreen", p1a: "Updated why", p2: "itc", p2a: "ITC why" });
  });

  it("shows Unsaved changes only once something changed, and Cancel hands back to the panel", async () => {
    await render();
    expect(container.textContent).not.toContain("Unsaved changes");
    await click(button("Move Evergreen up"));
    expect(container.textContent).toContain("Unsaved changes");
    await click(button("Cancel"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not load until it is active", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(DialogProvider, null, createElement(Harness, { active: false }))));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps the edits and offers a reload when someone else saved first", async () => {
    await render();
    await click(button("Move Evergreen up"));
    fetchMock.mockImplementationOnce(() => reply(409, { error: "Someone else changed this response." }));
    await click(button("Save"));
    expect(container.querySelector("[role='alert']")?.textContent).toContain("Someone else changed this response.");
    expect(ranks()).toEqual(["Evergreen", "ITC Faculty-student engagement tool", "SimpleWaiver"]);
    expect(button("Reload")).not.toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("edits a response with no ranked choices as plain fields", async () => {
    await render({ ...DATA, blocks: null });
    expect(container.querySelector("[data-rank-card]")).toBeNull();
    expect(container.textContent).toContain("Why p1a");
  });
});
