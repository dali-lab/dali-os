// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() });
const confirm = vi.fn();
const post = vi.fn();
const bindingRow = vi.fn();
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));
vi.mock("~/components/os-chrome", () => ({ modalCardClass: () => "" }));
vi.mock("~/components/Modal", () => ({
  Modal: ({ children }: { children: React.ReactNode }) => children,
  ModalHeader: ({ title, subtitle }: { title: string; subtitle?: string }) =>
    createElement("div", null, createElement("h2", null, title), createElement("p", null, subtitle)),
}));
vi.mock("~/forms/components/FormBindingRow", () => ({
  FormBindingRow: (props: Record<string, unknown>) => {
    bindingRow(props);
    return createElement("div", null, "form-binding-row");
  },
}));
vi.mock("~/components/ui/floating", () => ({
  Select: ({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) =>
    createElement(
      "div",
      { "data-value": value, "data-testid": "lock" },
      options.map((o) => createElement("button", { key: o.value, type: "button", onClick: () => onChange(o.value) }, o.label)),
    ),
}));
vi.mock("~/components/ui/DateField", () => ({
  DateField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) =>
    createElement("input", { "aria-label": "Close date", value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
}));
vi.mock("~/components/ui/TimeField", () => ({
  TimeField: ({ value }: { value: string }) => createElement("span", null, value),
}));
vi.mock("~/projects/lib/term-forms-client", () => ({
  postTermFormAction: (fields: Record<string, string>) => post(fields),
  TERM_FORMS_ACTION_URL: "/api/core/term-forms",
}));

import { TermFormSettingsModal, type TermFormSettingsProps } from "../TermFormSettingsModal";

let root: Root;
let container: HTMLDivElement;
const onClose = vi.fn();
const onChanged = vi.fn();

const props = (over: Partial<TermFormSettingsProps> = {}): TermFormSettingsProps =>
  ({
    slot: "intent-to-work",
    slotLabel: "Intent to work",
    term: { id: "t27w", code: "27W" },
    binding: {
      bindingId: "b1",
      cycleId: "c1",
      formId: "f1",
      formName: "Winter intent form",
      published: true,
      publicToken: "tok",
      opensAt: null,
      closesAt: null,
      openedAt: "2026-12-01T12:00:00.000Z",
      closedAt: null,
      hasMapping: true,
      otherBidFormIds: [],
    },
    state: "open",
    forms: [{ id: "f2", name: "Other form", published: true }],
    responded: 58,
    missing: 3,
    gateAudience: null,
    onClose,
    onChanged,
    ...over,
  }) as TermFormSettingsProps;

async function mount(p: TermFormSettingsProps) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(TermFormSettingsModal, p)));
  return container;
}

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement;

beforeEach(() => {
  post.mockResolvedValue({ ok: true });
  confirm.mockResolvedValue(true);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe("TermFormSettingsModal", () => {
  it("titles the modal with the form and term", async () => {
    const el = await mount(props());
    expect(el.querySelector("h2")?.textContent).toBe("Intent to work settings");
    expect(el.textContent).toContain("Winter 2027");
  });

  it("changes the form through the term forms action, warning when answers are already in", async () => {
    await mount(props());
    expect(bindingRow).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bindIntent: "change-form",
        action: "/api/core/term-forms",
        fields: { slot: "intent-to-work", termId: "t27w" },
        binding: { formId: "f1", published: true, hasVersion: true },
        changeConfirm: {
          title: "Change the form?",
          description:
            "58 members already responded. Their answers stay under Winter intent form's questions. Members who haven't responded get the new form.",
        },
      }),
    );
    expect(bindingRow.mock.lastCall![0]).not.toHaveProperty("clearIntent");
  });

  it("changes the form without a warning while nobody has responded", async () => {
    await mount(props({ responded: 0 }));
    expect(bindingRow.mock.lastCall![0].changeConfirm).toBeUndefined();
  });

  it("saves a new close date only once it changes", async () => {
    const el = await mount(props());
    expect(button("Save").disabled).toBe(true);
    const input = el.querySelector("input[aria-label='Close date']") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "2027-01-20");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Save").click());
    expect(post).toHaveBeenCalledWith({
      slot: "intent-to-work",
      termId: "t27w",
      intent: "set-close-date",
      closesAt: new Date("2027-01-20T23:59:00").toISOString(),
    });
    expect(toast.success).toHaveBeenCalledWith("Close date saved.");
    expect(onChanged).toHaveBeenCalled();
  });

  it("hides the close date once the form is closed", async () => {
    const el = await mount(props({ state: "closed" }));
    expect(el.querySelector("input[aria-label='Close date']")).toBeNull();
  });

  it("locks the app on pick and notes who hasn't responded for the everyone group", async () => {
    const el = await mount(props());
    expect(el.textContent).not.toContain("haven't responded yet");
    await act(async () => button("Everyone active this term").click());
    expect(post).toHaveBeenCalledWith({ slot: "intent-to-work", termId: "t27w", intent: "set-lock", gateAudience: "Group" });
    expect(el.textContent).toContain("3 members haven't responded yet.");
  });

  it("puts the lock back when saving fails", async () => {
    post.mockResolvedValue({ ok: false, error: "Bind a form before locking the app to it." });
    const el = await mount(props({ gateAudience: "Mentors" }));
    await act(async () => button("Don't lock the app").click());
    expect((el.querySelector("[data-testid='lock']") as HTMLElement).dataset.value).toBe("Mentors");
    expect(el.textContent).toContain("Bind a form before locking the app to it.");
  });

  it("blocks undoing an opening once anyone has responded", async () => {
    const el = await mount(props());
    expect(button("Undo opening").disabled).toBe(true);
    expect(el.textContent).toContain("Members have already responded. To stop collecting, close the form.");
  });

  it("undoes an opening after confirming, then closes", async () => {
    await mount(props({ responded: 0 }));
    await act(async () => button("Undo opening").click());
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Undo opening Intent to work?", tone: "destructive" }));
    expect(post).toHaveBeenCalledWith({ slot: "intent-to-work", termId: "t27w", intent: "undo-open" });
    expect(onClose).toHaveBeenCalled();
  });

  it("does nothing when the undo isn't confirmed", async () => {
    confirm.mockResolvedValue(false);
    await mount(props({ responded: 0 }));
    await act(async () => button("Undo opening").click());
    expect(post).not.toHaveBeenCalled();
  });
});
