// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { renderDom } from "~/test-utils/render";

vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: vi.fn(async () => true) }) }));
vi.mock("~/components/collab/CommentComposer", () => ({ CommentComposer: () => createElement("div", { "data-testid": "composer" }) }));
vi.mock("~/components/doc/comments/RichCommentBody", () => ({ RichCommentBody: (p: { body: string }) => createElement("span", null, p.body) }));
vi.mock("./RichCommentBody", () => ({ RichCommentBody: (p: { body: string }) => createElement("span", null, p.body) }));

import { DocCommentsPanel } from "./DocCommentsPanel";
import { CommentsRail } from "~/components/collab/CommentsRail";

const comment = { id: "c1", parentId: null, author: "Ada", authorId: "u1", body: "Doc note", anchor: null, createdAt: new Date().toISOString() };

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ comments: [comment] }), { status: 200 })));
});
afterEach(() => vi.unstubAllGlobals());

const flush = () => act(async () => {
  await new Promise((r) => setTimeout(r, 0));
});

function actionRow(container: HTMLElement) {
  const reply = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Reply");
  expect(reply).toBeTruthy();
  return { row: reply!.parentElement!, reply: reply!, del: Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Delete"))! };
}

function expectTouchReveal(container: HTMLElement) {
  const { row, reply, del } = actionRow(container);
  expect(row.className).toContain("group-hover:opacity-100");
  expect(row.className).toContain("touch:opacity-100");
  expect(reply.className).toContain("touch:min-h-8");
  expect(del.className).toContain("touch:min-h-8");
}

describe("doc-level comment actions on touch", () => {
  it("DocCommentsPanel shows Reply and Delete without hover", async () => {
    const { container } = renderDom(createElement(DocCommentsPanel, { pageId: "p1", currentUserId: "u1", canComment: true, open: true, onClose: () => {}, variant: "inline" }));
    await flush();
    expectTouchReveal(container);
  });

  it("CommentsRail shows Reply and Delete without hover", async () => {
    const { container } = renderDom(createElement(CommentsRail, { targetType: "doc", targetId: "p1", currentUserId: "u1", canComment: true }));
    await flush();
    expectTouchReveal(container);
  });
});
