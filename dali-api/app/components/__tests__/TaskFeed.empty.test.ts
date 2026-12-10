import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));

import { TaskFeed } from "../AttentionPanel";

describe("TaskFeed empty state", () => {
  it("shows the all-ticked art with the tab's copy", () => {
    const html = renderToStaticMarkup(createElement(TaskFeed, { cards: [], tab: "work" }));
    expect(html).toContain('data-empty-state-art="all-ticked"');
    expect(html).toContain("You&#x27;re all caught up");
    expect(html).toContain("New project tasks will show up here.");
  });
});
