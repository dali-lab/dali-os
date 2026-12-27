// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/components/ui/Drawer", () => ({
  Drawer: ({ open, title, children }: { open: boolean; title: string; children: React.ReactNode }) =>
    open ? createElement("section", null, createElement("h2", null, title), children) : null,
}));

import { TermFormStatus, WeekFormsDialog } from "../TermFormStatus";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render(ui: React.ReactNode, userTimeZone = "America/New_York") {
  const Stub = createRoutesStub([{ id: "routes/layout", path: "/", loader: () => ({ userTimeZone }), Component: () => ui }]);
  await act(async () => {
    root.render(createElement(Stub));
    await new Promise((r) => setTimeout(r, 0));
  });
}

const response = {
  submittedAt: "2026-10-12T12:00:00.000Z",
  rows: [
    { key: "a", label: "How is it going?", value: "" },
    {
      key: "f",
      label: "Notes",
      value: "plan.pdf",
      files: [{ name: "plan.pdf", key: "uploads/a/plan.pdf" }],
    },
  ],
};

describe("TermFormStatus", () => {
  it("opens one response in the shared drawer with the shared blank and file links", async () => {
    await render(createElement(TermFormStatus, { response, formName: "Week 5 check-in", personName: "Ada Example" }));
    act(() => container.querySelector("button")!.click());
    const text = document.body.textContent ?? "";
    expect(text).toContain("Week 5 check-in");
    expect(text).toContain("Ada Example");
    expect(text).toContain("How is it going?");
    expect(text).toContain("—");
    expect(text).not.toContain("None");
    const link = document.body.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/api/upload/raw?key=uploads%2Fa%2Fplan.pdf");
    expect(link.textContent).toBe("plan.pdf");
  });

  it("says nothing was submitted without a response", async () => {
    await render(createElement(TermFormStatus, { response: undefined, formName: "F", personName: "Ada" }));
    expect(container.textContent).toContain("Not submitted");
  });
});

describe("the day a form was sent", () => {
  const late = { ...response, submittedAt: "2026-10-12T03:00:00.000Z" };

  it("is the reader's own day in the drawer", async () => {
    await render(createElement(TermFormStatus, { response: late, formName: "F", personName: "Ada" }), "Asia/Seoul");
    act(() => container.querySelector("button")!.click());
    expect(document.body.textContent).toContain("Ada · Oct 12");
  });

  it("is the reader's own day in the week dialog", async () => {
    const sides = [{ role: "mentor" as const, personId: "u1", personName: "Ada", photoUrl: null, formName: "F", response: late }];
    await render(createElement(WeekFormsDialog, { open: true, onClose: () => {}, sides }), "Asia/Seoul");
    expect(document.body.textContent).toContain("Oct 12");
  });
});

describe("WeekFormsDialog", () => {
  it("shows the shared blank and file links in each person's column", async () => {
    await render(
        createElement(WeekFormsDialog, {
          open: true,
          onClose: () => {},
          sides: [
            { role: "mentor", personId: "u1", personName: "Ada", photoUrl: null, formName: "Mentor Form", response },
          ],
        }),
    );
    const text = document.body.textContent ?? "";
    expect(text).toContain("—");
    expect(text).not.toContain("None");
    expect(document.body.querySelector("a")?.getAttribute("href")).toContain("/api/upload/raw?key=");
  });
});
