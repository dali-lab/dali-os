// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "UTC" }));

import { DialogProvider } from "~/components/ui/dialog";
import { OfferingDiscussion, type DiscussionPost } from "../OfferingDiscussion";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

const post: DiscussionPost = {
  id: "p1",
  kind: "Announcement",
  body: "Bring laptops",
  sentAt: "2026-12-01T15:00:00Z",
  authorId: "ins",
  author: { firstName: "Grace", lastName: "Hopper" },
  replies: [],
};

function mount(props: Parameters<typeof OfferingDiscussion>[0]) {
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(DialogProvider, null, createElement(OfferingDiscussion, props)) },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  const r = createRoot(container);
  root = r;
  act(() => r.render(createElement(Stub, { initialEntries: ["/"] })));
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
  document.body.innerHTML = "";
});

const buttons = () => Array.from(document.body.querySelectorAll("button")).map((b) => b.textContent?.trim());

describe("OfferingDiscussion", () => {
  it("gives instructors only an announcement composer; conversation goes on the board", () => {
    mount({ posts: [post], currentUserId: "ins", canAnnounce: true });
    expect(buttons()).toContain("New announcement");
    expect(buttons()).not.toContain("New post");
    expect(buttons()).toContain("Reply");
    expect(buttons()).toContain("Delete");
  });

  it("says when there are no announcements yet", () => {
    mount({ posts: [], currentUserId: "ins", canAnnounce: true });
    expect(document.body.textContent).toContain("No announcements yet.");
  });

  it("renders read-only with no composer, reply or delete", () => {
    mount({ posts: [post], currentUserId: "ins", canAnnounce: true, readOnly: true });
    expect(buttons()).toEqual([]);
    expect(document.body.textContent).toContain("Bring laptops");
  });
});
