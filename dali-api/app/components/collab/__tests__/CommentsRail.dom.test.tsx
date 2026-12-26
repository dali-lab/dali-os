// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom } from "~/test-utils/render";
import { CommentsRail } from "../CommentsRail";

afterEach(() => vi.unstubAllGlobals());

const mount = async (canComment: boolean, fetched: () => Promise<Response>) => {
  vi.stubGlobal("fetch", vi.fn(fetched));
  const { container } = renderDom(
    <DialogProvider>
      <CommentsRail targetType="file" targetId="f1" currentUserId="u1" canComment={canComment} />
    </DialogProvider>,
  );
  await act(async () => {});
  return container;
};
const none = () => Promise.resolve(new Response(JSON.stringify({ comments: [] })));

describe("CommentsRail with no comments", () => {
  it("says so to someone who can only view, once loaded", async () => {
    expect((await mount(false, none)).textContent).toContain("No comments yet.");
    expect((await mount(false, () => new Promise(() => {}))).textContent).not.toContain("No comments yet.");
  });

  it("leaves it to the comment box for someone who can write", async () => {
    expect((await mount(true, none)).textContent).not.toContain("No comments yet.");
  });
});
