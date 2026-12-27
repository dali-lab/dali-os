// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { VersionResults } from "~/forms/components/VersionResults";
import { renderDom } from "~/test-utils/render";

const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const press = async (label: string) => {
  const found = [...document.querySelectorAll("button")].filter((b) => b.textContent === label).at(-1);
  if (!found) throw new Error(`No button ${label}`);
  await act(async () => found.click());
  await wait(20);
};

it("keeps a deleted response open until the list has been read again", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const results = {
    versionId: "v1", isPartnerApplicationForm: false, totalCount: 1, matchCount: 1, page: 1, hasNext: false,
    columns: [], hiddenColumns: [], slotOptions: [], filterQuestions: [],
    responses: [
      { id: "s1", createdAt: "2026-05-20T10:00:00.000Z", name: "Ada", email: null, slot: null, submitterIp: null, partnerApplication: null, rows: [], deleteEffects: [] },
    ],
  };
  let release = () => {};
  let reads = 0;
  const router = createMemoryRouter(
    [
      {
        path: "/",
        loader: () => (reads++ === 0 ? null : new Promise((r) => (release = () => r(null)))),
        action: () => ({ ok: true }),
        element: (
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
                <VersionResults formId="f1" versionNumber={1} results={results as never} />
              </SidePanelSlotProvider>
            </DialogProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: ["/?side=response:s1"] },
  );
  renderDom(<RouterProvider router={router} />);
  await wait(20);
  const navigate = vi.spyOn(router, "navigate");
  await press("Delete response");
  await press("Delete");
  await wait(50);
  expect(reads).toBe(2);
  expect(navigate).not.toHaveBeenCalled();
  release();
  await wait(50);
  release();
  await wait(50);
  expect(router.state.location.search).toBe("");
  vi.unstubAllGlobals();
});
