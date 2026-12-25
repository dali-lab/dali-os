// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { getButton, renderDom } from "~/test-utils/render";
import { UnpublishForm } from "../manage/UnpublishForm";

const action = vi.fn();
const mount = () => {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <DialogProvider><UnpublishForm type="Workshop" /></DialogProvider>,
      action: async ({ request }) => {
        action(Object.fromEntries(await request.formData()));
        return null;
      },
    },
  ]);
  return renderDom(<Stub />);
};
const dialog = () => document.querySelector("[role=alertdialog], [role=dialog]")!;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

beforeEach(() => action.mockReset());

it("asks before unpublishing, and does nothing when cancelled", async () => {
  const { container } = mount();
  await settle();
  await act(async () => getButton(container, "Unpublish").click());
  expect(dialog().textContent).toContain("Unpublish this workshop?");
  expect(dialog().textContent).toContain("Any calendar invites for upcoming sessions are cancelled.");
  await act(async () => getButton(dialog(), "Cancel").click());
  await settle();
  expect(action).not.toHaveBeenCalled();
});

it("unpublishes once confirmed", async () => {
  const { container } = mount();
  await settle();
  await act(async () => getButton(container, "Unpublish").click());
  await act(async () => getButton(dialog(), "Unpublish").click());
  await settle();
  expect(action).toHaveBeenCalledExactlyOnceWith({ intent: "set-status", status: "Draft" });
});
