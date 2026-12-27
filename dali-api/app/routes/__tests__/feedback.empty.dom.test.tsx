// @vitest-environment jsdom
import { act, createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { createRoutesStub } from "react-router";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/mentions.server", () => ({}));
vi.mock("~/lib/rate-limit", () => ({ checkRateLimit: vi.fn() }));
vi.mock("~/lib/feedback.server", () => ({ requireFeedbackViewer: vi.fn() }));
vi.mock("~/lib/feedback-feed.server", () => ({ loadFeedbackPage: vi.fn() }));
vi.mock("~/lib/reactions.server", () => ({ toggleReaction: vi.fn() }));
vi.mock("~/components/feedback/FeedbackComposer", () => ({
  useFeedbackComposer: () => ({ compose: vi.fn(), ui: null }),
}));

import FeedbackFeed from "../feedback";

describe("feature requests empty feed", () => {
  it("pictures an empty feed with the chat art", async () => {
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: FeedbackFeed as never,
        loader: () => ({ items: [], nextCursor: null, alumniView: false, source: "all" }),
      },
    ]);
    const { container } = renderDom(createElement(Stub, { initialEntries: ["/"] }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.querySelector('[data-empty-state-art="chat-plus"]')).not.toBeNull();
    expect(container.textContent).toContain("No requests yet");
    expect(container.textContent).toContain("Feature requests from members and alumni show up here.");
  });
});
