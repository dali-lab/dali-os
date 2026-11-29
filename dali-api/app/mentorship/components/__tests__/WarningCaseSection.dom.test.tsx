// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { WarningCaseSection } from "../WarningCaseSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const warning = {
  id: "w1",
  reason: "missed",
  notes: "Missed two mentor check-ins in a row; no heads-up.",
  occurredOn: "2026-11-03",
  termCode: "26S",
  status: "open",
  submittedBy: "Admin User",
  investigatorId: "",
  linkUrl: "",
  willAcceptReapp: "",
  stage: "pending",
  meeting1On: "",
  meeting1Notes: "",
  meeting2On: "",
  meeting2Notes: "",
} as never;

async function mount(w = warning) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => createElement(ToastProvider, null, createElement(WarningCaseSection, { warnings: [w], people: [{ id: "u1", name: "Ada" }] })),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
}

const buttons = () => [...document.body.querySelectorAll("button")];

describe("WarningCaseSection", () => {
  it("lays the warning out as on the admin Activity board", async () => {
    await mount();
    const text = container.textContent ?? "";
    expect(text).toContain("Warning");
    expect(text).toContain("Missed two mentor check-ins");
    expect(text).toContain("Nov 3, 2026 · 26S");
    expect(text).toContain("Submitted by Admin User");
    expect(text).toContain("Investigator");
    expect(text).toContain("Meeting 1");
    expect(text).toContain("Not scheduled");
  });

  it("keeps the stage, can-reapply and resolve controls behind the status pill", async () => {
    await mount();
    const pill = buttons().find((b) => b.textContent?.includes("Pending"))!;
    expect(buttons().some((b) => b.textContent === "Mark resolved")).toBe(false);
    await act(async () => pill.click());
    expect(document.body.textContent).toContain("Can reapply");
    expect(buttons().some((b) => b.textContent === "Mark resolved")).toBe(true);
  });

  it("shows a resolved warning's pill as Resolved with Reopen inside", async () => {
    await mount({ ...(warning as object), status: "resolved" } as never);
    const pill = buttons().find((b) => b.textContent?.includes("Resolved"))!;
    await act(async () => pill.click());
    expect(buttons().some((b) => b.textContent === "Reopen")).toBe(true);
  });
});
