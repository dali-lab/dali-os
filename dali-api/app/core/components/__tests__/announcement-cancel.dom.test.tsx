// @vitest-environment jsdom
import { act } from "react";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { expect, it, vi } from "vitest";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server");
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import { AnnouncementsPage } from "../AnnouncementsPage";

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const announcement = {
  id: "a1", title: "Demo day", body: null, status: "scheduled", lastError: null, author: "Ada", audience: "Whole lab",
  sendAt: "2027-01-03T03:30:00Z", dueAt: null, ccDartmouth: false, recipients: 10, completed: 0,
};

async function cancel(canceled: boolean) {
  let pending = [announcement];
  let sent: unknown[] = [];
  const router = createMemoryRouter([
    {
      path: "/",
      HydrateFallback: () => null,
      loader: () => ({ members: [], groups: [], publishedForms: [], pending, sent, sentNextCursor: null, matching: 1, total: 1 }),
      action: () => {
        pending = [];
        if (!canceled) sent = [{ ...announcement, status: "sent" }];
        return { ok: true, canceled };
      },
      Component: function Page() {
        return (
          <ToastProvider>
            <DialogProvider>
              <PageRowControlsScope>
                <PageTabRow label="Views" tabs={[]} />
                <AnnouncementsPage data={useLoaderData() as never} />
              </PageRowControlsScope>
            </DialogProvider>
          </ToastProvider>
        );
      },
    },
  ]);
  renderDom(<RouterProvider router={router} />);
  await settle();
  await act(async () => getButton(document, "Cancel send").click());
  await settle();
  await act(async () => getButton(document, "Cancel announcement").click());
  await settle();
  return document.querySelector("[data-toasts]")!.textContent;
}

it("says so when the announcement had already gone out", async () => {
  expect(await cancel(false)).toContain("It already went out.");
});

it("says nothing about it when the cancel was in time", async () => {
  expect(await cancel(true)).not.toContain("It already went out.");
});
