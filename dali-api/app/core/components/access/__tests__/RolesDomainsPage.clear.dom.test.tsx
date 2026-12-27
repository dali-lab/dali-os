// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it } from "vitest";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";
import type { AccessMember } from "~/core/lib/access";
import { RolesDomainsPage } from "../RolesDomainsPage";

const ada = {
  id: "u1",
  name: "Ada Lovelace",
  email: null,
  photoUrl: null,
  isLabMember: true,
  isAlum: false,
  access: "none",
  envAdmin: false,
  coreTitles: [],
  domains: [],
  otherLeads: [],
} satisfies AccessMember;

it("clears the search as well when nobody matches", async () => {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => (
        <ToastProvider>
          <DialogProvider>
            <SidePanelSlotProvider>
              <RolesDomainsPage data={{ members: [ada], domains: [], term: "26F", viewerIsAdmin: false }} />
            </SidePanelSlotProvider>
          </DialogProvider>
        </ToastProvider>
      ),
    },
  ]);
  const { container: page } = renderDom(<Stub initialEntries={["/?q=zzz&role=core"]} />);
  expect(page.textContent).toContain("No one matches");
  const clear = [...page.querySelectorAll("button")].filter((b) => /^Clear/.test(b.textContent ?? "")).pop()!;
  await act(async () => clear.click());
  await act(async () => void (await new Promise((r) => setTimeout(r, 350))));
  expect(page.textContent).toContain("Ada Lovelace");
  expect(page.querySelector<HTMLInputElement>('input[placeholder^="Search by name"]')!.value).toBe("");
});
