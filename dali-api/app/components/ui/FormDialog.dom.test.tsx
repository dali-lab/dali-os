// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { getButton, renderDom, typeInto } from "~/test-utils/render";
import { FormDialog } from "./FormDialog";
import { FormField } from "./FormField";

async function mount(result: unknown) {
  const sent = vi.fn();
  const onClose = vi.fn();
  const Page = () => (
    <FormDialog title="New thing" intent="thing-new" submitLabel="Create" onClose={onClose}>
      <FormField name="name" label="Name" required />
    </FormDialog>
  );
  const Stub = createRoutesStub([{ path: "/", Component: Page, action: async ({ request }) => { sent(Object.fromEntries(await request.formData())); return result; } }]);
  renderDom(<Stub />);
  await act(async () => {});
  const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
  typeInto(dialog.querySelector<HTMLInputElement>("input[name=name]")!, "Kayak");
  const save = async () => {
    await act(async () => getButton(dialog, "Create").click());
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  };
  return { sent, onClose, dialog, save };
}

it("posts its fields with the intent, and closes once saved", async () => {
  const { sent, onClose, save } = await mount({ ok: true });
  await save();
  expect(sent).toHaveBeenCalledWith({ intent: "thing-new", name: "Kayak" });
  expect(onClose).toHaveBeenCalledOnce();
});

it("stays open with what was typed when the save fails, and says why", async () => {
  const { onClose, dialog, save } = await mount({ error: "That name is taken." });
  await save();
  expect(onClose).not.toHaveBeenCalled();
  expect(dialog.textContent).toContain("That name is taken.");
  expect(dialog.querySelector<HTMLInputElement>("input[name=name]")!.value).toBe("Kayak");
});

it("names itself after its title", async () => {
  const { dialog } = await mount(null);
  expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)!.textContent).toBe("New thing");
});
