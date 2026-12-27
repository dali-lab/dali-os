// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoutesStub } from "react-router";
import { expect, it } from "vitest";
import { ToastProvider } from "~/components/ui/toast";
import { click, getButton, renderDom } from "~/test-utils/render";
import { MembersBulkBar } from "../MembersBulkBar";
import type { MemberRow } from "../MembersTable";

const row = (id: string) => ({ id, firstName: id, lastName: "", email: null }) as MemberRow;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

it("says a status change went through and doesn't reopen it for the next person ticked", async () => {
  let select: (rows: MemberRow[]) => void = () => {};
  function Page() {
    const [rows, setRows] = useState([row("ada")]);
    select = setRows;
    return (
      <ToastProvider>
        <MembersBulkBar selected={rows} canEdit canGrantRoles={false} groups={[]} domains={[]} onClear={() => setRows([])} />
      </ToastProvider>
    );
  }
  let answer = () => {};
  const action = () => {
    act(() => select([]));
    return new Promise((r) => (answer = () => r({ ok: true, changed: 1 })));
  };
  const Stub = createRoutesStub([{ path: "/", Component: Page }, { path: "/members/bulk", action: action as never }]);
  const { container } = renderDom(<Stub />);
  click(getButton(container, "Roles"));
  await settle();
  click([...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((i) => i.textContent === "Change status")!);
  await settle();
  click(getButton(document, "Update"));
  await settle();
  expect(container.querySelector("[data-testid=members-bulk-bar]")).toBeNull();
  answer();
  await settle();
  expect(document.querySelector("[data-toasts]")!.textContent).toContain("Updated 1 person.");
  act(() => select([row("bea")]));
  expect(container.querySelector("[data-testid=members-bulk-bar]")).not.toBeNull();
  expect(document.querySelector("[role=dialog]")).toBeNull();
});
