// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";

const nav = vi.hoisted(() => ({
  submit: vi.fn(),
  actionData: undefined as { error?: string; ok?: boolean } | undefined,
}));

vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router")>()),
  useSubmit: () => nav.submit,
  useActionData: () => nav.actionData,
  useNavigation: () => ({ state: "idle" }),
}));
vi.mock("~/components/doc", () => ({
  DocEditor: ({ initialContent }: { initialContent: unknown }) =>
    createElement("div", null, `doc:${JSON.stringify(initialContent)}`),
  countWords: () => 0,
}));

import { OfferingApplyForm } from "~/education/components/OfferingApplyForm";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = [{ type: "paragraph", content: [{ type: "text", text: "See you in class", styles: {} }] }];
let container: HTMLDivElement;
let root: Root;

function render(props: Partial<Parameters<typeof OfferingApplyForm>[0]> = {}) {
  act(() => {
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(OfferingApplyForm, {
          questions: [{ key: "why", type: "text", required: true, data: { label: "Why" } }],
          description: null,
          defaultAnswers: { why: "Curious" },
          submitLabel: "Submit application",
          versionUpdatedAt: "2026-01-01T00:00:00.000Z",
          formName: "Intro",
          confirmationMessage: message,
          backHref: "/education/o1",
          ...props,
        }),
      ),
    );
  });
}

beforeEach(() => {
  nav.submit.mockClear();
  nav.actionData = undefined;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("OfferingApplyForm", () => {
  it("posts the answers and the version fingerprint", async () => {
    render();
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    const fd = nav.submit.mock.calls[0][0] as FormData;
    expect(fd.get("answers")).toBe(JSON.stringify({ why: "Curious" }));
    expect(fd.get("versionUpdatedAt")).toBe("2026-01-01T00:00:00.000Z");
    expect(nav.submit.mock.calls[0][1]).toEqual({ method: "post" });
  });

  it("does not post while a required answer is missing", async () => {
    render({ defaultAnswers: {} });
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(nav.submit).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe('"Why" is required.');
  });

  it("shows the action error", () => {
    nav.actionData = { error: "Registration isn't open for this offering." };
    render();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe("Registration isn't open for this offering.");
  });

  it("shows the confirmation message and a link back once the application is in", () => {
    nav.actionData = { ok: true };
    render();
    expect(container.textContent).toContain("Submitted");
    expect(container.textContent).toContain(JSON.stringify(message));
    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelector("a")!.getAttribute("href")).toBe("/education/o1");
  });
});
