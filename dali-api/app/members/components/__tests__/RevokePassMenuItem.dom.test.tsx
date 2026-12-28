// @vitest-environment jsdom
import { act } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { PageBarSlotProvider, usePageMenu } from "~/components/shell/page-bar-slot";
import type { PageMenuItem } from "~/components/shell/page-menu";
import { RevokePassMenuItem } from "~/members/components/MemberProfileView";
import { click, getButton, renderDom } from "~/test-utils/render";

let menu: PageMenuItem[] = [];
function Probe() {
  menu = usePageMenu().items.filter(Boolean) as PageMenuItem[];
  return null;
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));

async function openConfirm(result: unknown) {
  const posted: string[] = [];
  const router = createMemoryRouter([
    {
      path: "/",
      action: async ({ request }) => {
        posted.push(String((await request.formData()).get("intent")));
        return result;
      },
      Component: () => (
        <ToastProvider>
          <DialogProvider>
            <PageBarSlotProvider>
              <RevokePassMenuItem firstName="Mira" />
              <Probe />
            </PageBarSlotProvider>
          </DialogProvider>
        </ToastProvider>
      ),
    },
  ]);
  renderDom(<RouterProvider router={router} />);
  await settle();
  const row = menu.find((m) => m.key === "revoke-pass") as PageMenuItem & { onSelect: () => void };
  act(() => row.onSelect());
  await settle();
  return { posted, row };
}

describe("RevokePassMenuItem", () => {
  it("asks before it revokes, then says it's done", async () => {
    const { posted, row } = await openConfirm(null);
    expect(row).toMatchObject({ group: "end", label: "Revoke check-in pass", safety: "asks", destructive: true });
    expect(document.body.textContent).toContain("Revoke Mira's check-in pass?");
    expect(posted).toEqual([]);
    click(getButton(document.body, "Revoke"));
    await settle();
    expect(posted).toEqual(["revoke-wallet-pass"]);
    expect(document.body.textContent).toContain("Check-in pass revoked");
  });

  it("sends nothing when cancelled", async () => {
    const { posted } = await openConfirm(null);
    click(getButton(document.body, "Cancel"));
    await settle();
    expect(posted).toEqual([]);
  });

  it("shows why it failed", async () => {
    await openConfirm({ error: "You don't have permission to reset this member's pass." });
    click(getButton(document.body, "Revoke"));
    await settle();
    expect(document.body.textContent).toContain("You don't have permission");
    expect(document.body.textContent).not.toContain("Check-in pass revoked");
  });
});
