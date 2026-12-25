// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { getButton, renderDom } from "~/test-utils/render";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/components/collab/PresenceProvider", () => ({ PresenceProvider: () => null }));
vi.mock("~/education/components/OfferingPhotos", () => ({ OfferingPhotosField: () => null }));
vi.mock("~/education/components/OfferingFields", () => ({ OfferingFields: () => null }));
vi.mock("~/education/components/InstructorPicker", () => ({ InstructorPicker: () => null }));

import { OverviewTab } from "../DetailsTab";

it("asks before removing an external instructor", async () => {
  const posts: unknown[] = [];
  const data = {
    collabToken: null, instructorCandidates: [], memberInstructorIds: [], userName: "Ada", isCore: true,
    externalInstructors: [{ userId: "ext-1", name: "Grace Hopper" }],
    offering: { id: "o1", type: "Workshop", status: "Published", capacity: 10, photos: [] },
  } as unknown as Parameters<typeof OverviewTab>[0]["data"];
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <DialogProvider><OverviewTab data={data} items={[]} onNav={vi.fn()} /></DialogProvider>,
      action: async ({ request }) => {
        posts.push(Object.fromEntries(await request.formData()));
        return null;
      },
    },
  ]);
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  const { container } = renderDom(<Stub />);
  await settle();
  const ask = () => act(async () => container.querySelector<HTMLElement>('[aria-label="Remove Grace Hopper"]')!.click());
  const answer = async (label: string) => {
    await act(async () => getButton(document.querySelector("[role=dialog]")!, label).click());
    await settle();
  };
  await ask();
  await answer("Cancel");
  expect(posts).toEqual([]);
  await ask();
  await answer("Remove");
  expect(posts).toEqual([{ intent: "remove-external-instructor", userId: "ext-1" }]);
});
