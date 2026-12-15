// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderDom } from "~/test-utils/render";

vi.mock("~/components/doc", () => ({ uploadEditorImage: vi.fn(), IMAGE_UPLOAD_ACCEPT: "image/*" }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ info: vi.fn() }) }));

import { PageCover } from "./PageCover";

describe("PageCover", () => {
  it("shows Change and Remove on touch and on keyboard focus, and on hover only for a mouse", () => {
    const { container } = renderDom(createElement(PageCover, { coverImageUrl: "/x.png", canEdit: true, onChange: () => {} }));
    const change = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Change"))!;
    const row = change.parentElement!.className.split(" ");
    expect(row).toEqual(expect.arrayContaining(["opacity-0", "group-hover:opacity-100", "focus-within:opacity-100", "touch:opacity-100"]));
    for (const b of container.querySelectorAll("button")) expect(b.className).toContain("touch:min-h-10");
  });

  it("has no buttons for readers", () => {
    const { container } = renderDom(createElement(PageCover, { coverImageUrl: "/x.png", canEdit: false, onChange: () => {} }));
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });
});
