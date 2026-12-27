// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("~/components/doc", () => ({
  IMAGE_UPLOAD_ACCEPT: "image/*",
  uploadEditorImage: vi.fn(),
  DocEditor: ({ editable, initialContent }: { editable: boolean; initialContent: unknown }) => (
    <div data-editable={editable}>{JSON.stringify(initialContent)}</div>
  ),
}));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ error: vi.fn(), info: vi.fn() }) }));

import { ReviewDetail } from "../ReviewDetail";
import type { ReviewEntry } from "~/journeys/lib/studio.server";
import type { StudioKind, StudioWork } from "~/journeys/lib/studio-types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const entry = (kind: StudioKind, work: StudioWork): ReviewEntry => ({
  submission: {
    id: "s1",
    status: "submitted",
    work,
    selfChecks: { self: true },
    mentorChecks: {},
    mentorNote: null,
    reviewerName: null,
    submittedAt: null,
    reviewedAt: null,
  },
  studio: {
    kind,
    title: "Critique",
    brief: "",
    criteria: [
      { id: "self", label: "Named the problems", mode: "self" },
      { id: "m", label: "Clear reasoning", mode: "mentor" },
    ],
  },
  learner: { id: "l", name: "Mira Chen", photoUrl: null },
  moduleTitle: "Module",
  journeyTitle: "Journey",
  labHref: "/journeys/eng/j1/m1?view=lab",
});

async function open(e: ReviewEntry) {
  const Stub = createRoutesStub([{ path: "/", Component: () => <ReviewDetail entry={e} /> }]);
  await act(async () => root.render(<Stub />));
}

it("shows the board the learner sent, with no way to change it", async () => {
  await open(entry("canvas", { items: [{ id: "i1", type: "sticky", x: 0, y: 0, width: 100, height: 100, text: "Low contrast" }] }));
  const work = container.querySelector("section[aria-label='Work by Mira']")!;
  expect(work.textContent).toContain("Low contrast");
  expect(work.querySelector("[role=toolbar]")).toBeNull();
});

it("shows the document the learner sent, read-only", async () => {
  await open(entry("document", { doc: [{ type: "paragraph", content: "As a volunteer" }] as never }));
  const work = container.querySelector("section[aria-label='Work by Mira']")!;
  expect(work.textContent).toContain("As a volunteer");
  expect(work.querySelector("[data-editable]")!.getAttribute("data-editable")).toBe("false");
});

it("lists the checks with the learner's own ticks, which the reviewer can't change", async () => {
  await open(entry("canvas", { items: [] }));
  expect(container.textContent).toContain("Clear reasoning");
  const tick = container.querySelector<HTMLInputElement>("input[type=checkbox]")!;
  expect([tick.checked, tick.disabled]).toEqual([true, true]);
});
