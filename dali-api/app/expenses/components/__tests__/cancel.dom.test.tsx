// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Modal } from "~/components/Modal";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";
import { ExpenseCard } from "../ExpenseCard";
import { NoReceiptForm } from "../NoReceiptForm";
import type { ExpenseActions } from "../useExpenseActions";
import { view } from "./fixtures";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const actions: ExpenseActions = { submit: vi.fn(), busy: false, pendingIntent: null, error: null, result: null };

async function mount(body: ReactNode, onClose: () => void) {
  const element = (
    <ToastProvider>
      <DialogProvider>
        <h1 id="t">Expense</h1>
        <Modal open onClose={onClose} labelledBy="t">
          {body}
        </Modal>
      </DialogProvider>
    </ToastProvider>
  );
  renderDom(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
  await settle();
}

const forms = {
  "an expense": (onClose: () => void) => (
    <ExpenseCard expense={view()} viewer={{ userId: "filer", isCore: false, isStaff: false, ownedCardIds: [] }} cards={[]} categories={[]} actions={actions} onClose={onClose} />
  ),
  "a no-receipt expense": (onClose: () => void) => (
    <NoReceiptForm cards={[]} categories={[]} busy={false} error={null} onCancel={onClose} onFiles={() => {}} onSubmit={() => {}} />
  ),
};

describe.each(Object.entries(forms))("Cancel on %s", (_, form) => {
  it("closes at once with no edits, and asks once something is typed", async () => {
    const onClose = vi.fn();
    await mount(form(onClose), onClose);
    click(getButton(document, "Cancel"));
    expect(onClose).toHaveBeenCalledOnce();
    typeInto(document.querySelector<HTMLInputElement>("[role=dialog] input[type=text], [role=dialog] input:not([type]), [role=dialog] textarea")!, "Something else");
    click(getButton(document, "Cancel"));
    await settle();
    expect(document.body.textContent).toContain("Discard changes?");
    expect(onClose).toHaveBeenCalledOnce();
  });
});
