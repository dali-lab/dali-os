// @vitest-environment jsdom
import { act } from "react";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";
import { expect, it, vi } from "vitest";
import { PageRowControlsScope, PageTabRow } from "~/components/os-page";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server");
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import { ListservPage } from "../listserv/ListservPage";

const submission = (id: string) => ({
  id,
  status: "Submitted",
  subject: `Subject ${id}`,
  content: [],
  attachments: [],
  sendBy: null,
  sentOn: null,
  note: null,
  feedback: null,
  submittedAt: "2026-03-01T12:00:00Z",
  submitter: { id: "me", name: "Grace Hopper" },
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const press = async (label: string) => {
  const button = [...document.querySelectorAll("button")].filter((b) => b.textContent?.trim() === label).pop()!;
  await act(async () => button.click());
  await settle();
};

async function open(refuse = false) {
  let submissions = [submission("a"), submission("b")];
  const Page = () => <ListservPage data={useLoaderData() as never} />;
  const router = createMemoryRouter(
    [
      {
        path: "/",
        HydrateFallback: () => null,
        loader: () => ({
          viewerId: "me",
          isAdmin: false,
          isLead: false,
          lead: null,
          fromAddress: "x@y.edu",
          candidates: [],
          today: "2026-03-10",
          submissions,
        }),
        action: async ({ request }) => {
          const form = await request.formData();
          if (refuse) return Response.json({ ok: false, error: "It was already sent." }, { status: 409 });
          submissions = submissions.filter((s) => s.id !== form.get("id"));
          return { ok: true, done: String(form.get("intent")) };
        },
        element: (
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
                <PageRowControlsScope>
                  <PageTabRow label="Views" tabs={[]} />
                  <Page />
                </PageRowControlsScope>
              </SidePanelSlotProvider>
            </DialogProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: ["/?side=submission%3Aa"] },
  );
  renderDom(<RouterProvider router={router} />);
  await settle();
  await press("Withdraw");
  await press("Withdraw");
  return router;
}
const toasts = () => document.querySelector("[data-toasts]")!.textContent;

it("says a submission was withdrawn and closes its panel", async () => {
  const router = await open();
  expect(toasts()).toContain("Submission withdrawn");
  expect(document.body.textContent).not.toContain("Subject a");
  expect(router.state.location.search).toBe("");
});

it("keeps the panel open and says why when it can't be withdrawn", async () => {
  const router = await open(true);
  expect(toasts()).toContain("It was already sent.");
  expect(router.state.location.search).toBe("?side=submission%3Aa");
});
