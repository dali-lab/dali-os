// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom } from "~/test-utils/render";

vi.mock("~/community/lib/gallery.server", () => ({}));
vi.mock("~/community/components/GalleryNavRow", () => ({ GalleryNavRow: () => null }));
vi.mock("~/community/components/NewGalleryPostsDialog", () => ({ NewGalleryPostsDialog: () => null }));
vi.mock("~/components/activities/HuntSpot", () => ({ HuntSpot: () => null }));

import GalleryPostPage from "../community.gallery.$postId";

it("says the day a photo was taken where the reader is", async () => {
  const post = {
    id: "p1", imageUrl: "/a", fullImageUrl: "/a", width: 1, height: 1, color: "#000", caption: null, hidden: false, reportCount: 0,
    createdAt: "2026-12-26T06:00:00Z", takenAt: "2026-12-26T06:00:00Z", albumId: null, albumTitle: null,
    author: { id: "u1", name: "Ada", classYear: null, photoUrl: null }, reactions: [], comments: [], mine: true, canModerate: false,
  };
  const Stub = createRoutesStub([
    {
      id: "routes/layout",
      loader: () => ({ userTimeZone: "America/Los_Angeles" }),
      children: [
        {
          path: "/",
          loader: () => ({ post, strip: null, similar: [], matched: false, userId: "u1" }),
          Component: () => <ToastProvider><DialogProvider><GalleryPostPage /></DialogProvider></ToastProvider>,
        },
      ],
    },
  ]);
  const { container } = renderDom(<Stub />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  expect(container.textContent).toContain("Taken Dec 25");
});
