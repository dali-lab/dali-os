// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/resources/lib/resources.server", () => ({}));
vi.mock("~/lib/pageAccess.server", () => ({}));
vi.mock("~/lib/page-share-access.server", () => ({}));
vi.mock("~/collab/read", () => ({}));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/components/sharing/ShareDialog", () => ({ ShareDialog: () => null }));

import ResourcesHubDoc from "../resources.$pageId.docs.$docId";

it("dates the doc by the reader's own day", async () => {
  const data = {
    hub: { id: "h1", title: "Design" }, docIds: [], state: "empty", doc: { id: "a", title: "Guide", updatedAt: "2026-12-01T03:00:00.000Z" },
    blocks: [], canEditDoc: false, banner: null, more: [],
  };
  const Stub = createRoutesStub([
    { id: "routes/layout", loader: () => ({ userTimeZone: "Asia/Seoul" }), children: [{ path: "/", loader: () => data, Component: ResourcesHubDoc }] },
  ]);
  const { container } = renderDom(<Stub />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  expect(container.textContent).toContain("Updated Dec 1");
});
