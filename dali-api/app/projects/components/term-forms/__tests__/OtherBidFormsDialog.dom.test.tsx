// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() });
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/components/os-chrome", () => ({ modalCardClass: () => "" }));
vi.mock("~/components/Modal", () => ({
  ModalCancel: ({ onCancel, children = "Cancel" }: { onCancel: () => void; children?: React.ReactNode }) =>
    createElement("button", { type: "button", onClick: onCancel }, children),
  Modal: ({ children }: { children: React.ReactNode }) => children,
  ModalHeader: ({ title, subtitle }: { title: string; subtitle?: string }) =>
    createElement("div", null, createElement("h2", null, title), subtitle && createElement("p", null, subtitle)),
}));

import { bindableForm } from "~/forms/lib/__tests__/bindable-form-fixture";
import { OtherBidFormsDialog } from "../BidIntent";

let root: Root;
let container: HTMLDivElement;
const onDone = vi.fn();

async function mount(current: string[]) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(OtherBidFormsDialog, {
        termId: "t27w",
        current,
        options: [
          bindableForm({ id: "engs", name: "ENGS 27W Project Bids", usedBy: [], questionCount: 4 }),
          bindableForm({ id: "design", name: "Design bids" }),
        ],
        onClose: vi.fn(),
        onDone,
      }),
    );
  });
}

const save = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Save")!;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("OtherBidFormsDialog", () => {
  it("shows the chosen forms and saves the whole list for the term", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await mount(["engs", "design"]);
    expect(container.textContent).toContain("ENGS 27W Project Bids");
    await act(async () => save().click());
    await flush();
    const body = fetchMock.mock.calls[0][1].body as FormData;
    expect(body.get("intent")).toBe("other-bid-forms");
    expect(body.get("termId")).toBe("t27w");
    expect(body.getAll("formId")).toEqual(["engs", "design"]);
    expect(toast.success).toHaveBeenCalledWith("Those forms now count as bids.");
    expect(onDone).toHaveBeenCalled();
  });

  it("says where each form is used", async () => {
    await mount([]);
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Other bid forms"]')!.click());
    const rows = [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(rows[0]).toContain("Not used · 4 questions · Apr 30");
    expect(rows[1]).toContain("Used by Fall 2026 Hiring");
  });

  it("shows the server's refusal and stays open", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ error: "Intent to Work is already a term form, so its responses count there." }, { status: 400 })),
    );
    await mount(["engs"]);
    await act(async () => save().click());
    await flush();
    expect(container.textContent).toContain("Intent to Work is already a term form");
    expect(onDone).not.toHaveBeenCalled();
  });
});
