// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { bindableForm } from "~/forms/lib/__tests__/bindable-form-fixture";
import { AssignFormModal } from "../AssignFormModal";
import type { FormAssignment } from "../../lib/form-assignments";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(props: { pairCount?: number; assignments?: FormAssignment[] } = {}) {
  const seen: Array<Record<string, FormDataEntryValue>> = [];
  const Stub = createRoutesStub([
    {
      path: "/",
      action: async ({ request }: { request: Request }) => {
        seen.push(Object.fromEntries(await request.formData()));
        return { ok: true, formName: "Midterm", week: 4, recipients: 12 };
      },
      Component: () =>
        createElement(
          ToastProvider,
          null,
          createElement(AssignFormModal, {
            open: true,
            onClose: vi.fn(),
            termId: "t1",
            forms: [bindableForm({ id: "f1", name: "Midterm" })],
            weeks: [1, 2, 3, 4, 5],
            defaultWeek: 4,
            pairCount: props.pairCount ?? 12,
            assignments: props.assignments ?? [],
          }),
        ),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
  return seen;
}

const text = () => document.body.textContent ?? "";
const submit = () =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === "Assign form" && b.className.includes("primary")) as
    | HTMLButtonElement
    | undefined;

describe("AssignFormModal", () => {
  it("shows all pairs with the real count and defaults to the current week", async () => {
    await mount();
    expect(text()).toContain("All mentorship pairs");
    expect(text()).toContain("12 pairs");
    expect(text()).toContain("Week 4");
  });

  it("keeps Assign form disabled until a form is chosen", async () => {
    await mount();
    expect(submit()!.disabled).toBe(true);
  });

  it("says where each form is used and assigns the pick", async () => {
    const seen = await mount();
    expect(document.querySelector('[aria-label="Form"]')!.textContent).toBe("Choose a form");
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Form"]')!.click());
    const option = document.querySelector<HTMLElement>('[role="option"]')!;
    expect(option.textContent).toBe("MidtermUsed by Fall 2026 Hiring");
    await act(async () => option.click());
    await act(async () => submit()!.click());
    expect(seen).toEqual([{ intent: "assign-form", termId: "t1", formId: "f1", week: "4" }]);
  });

  it("disables assigning when the term has no pairs", async () => {
    await mount({ pairCount: 0 });
    expect(submit()!.disabled).toBe(true);
  });
});
