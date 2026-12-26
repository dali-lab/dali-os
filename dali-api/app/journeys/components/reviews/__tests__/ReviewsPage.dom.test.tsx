// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("~/journeys/components/reviews/ReviewDetail", () => ({ ReviewDetail: () => <p>Detail</p> }));

import { ReviewsPage } from "../ReviewsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
afterEach(() => act(() => root.unmount()));

it("says once that the queue is empty, and never asks to pick from nothing", async () => {
  const Stub = createRoutesStub([
    { path: "/", Component: ReviewsPage, loader: () => ({ waiting: [], reviewed: [], nextCursor: null, counts: { waiting: 0, reviewed: 0 } }) },
  ]);
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(<Stub initialEntries={["/"]} />));
  await vi.waitFor(() => expect(container.textContent).toContain("Nothing waiting for review"));
  expect(container.textContent).not.toContain("Pick a submission");

  const reviewed = [...container.querySelectorAll("button")].find((b) => b.textContent === "Reviewed 0")!;
  await act(async () => reviewed.click());
  expect(container.textContent).toContain("No reviewed work yet.");
  expect(container.textContent).not.toContain("Nothing waiting for review");
});

it("lets the open review scroll, so Approve is in reach under a long queue", async () => {
  const entry = {
    submission: { id: "s1", status: "submitted", submittedAt: null },
    studio: { kind: "canvas", title: "Critique" },
    learner: { id: "l", name: "Mira Chen", photoUrl: null },
  };
  const Stub = createRoutesStub([
    { path: "/", Component: ReviewsPage, loader: () => ({ waiting: [entry], reviewed: [], nextCursor: null, counts: { waiting: 1, reviewed: 0 } }) },
  ]);
  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  await act(async () => root.render(<Stub initialEntries={["/"]} />));
  await vi.waitFor(() => expect(container.textContent).toContain("Detail"));
  const pane = [...container.querySelectorAll("p")].find((p) => p.textContent === "Detail")!.parentElement!;
  expect(pane.className).toMatch(/\bmin-h-0\b.*\boverflow-y-auto\b/);
});
