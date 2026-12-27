// @vitest-environment jsdom
import { MemoryRouter } from "react-router";
import { Plus } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { IconButton, IconLink } from "./IconButton";

describe("IconButton", () => {
  it("has two sizes and a danger tone", () => {
    const { container } = renderDom(
      <>
        <IconButton label="Small" icon={Plus} />
        <IconButton label="Page" icon={Plus} size="md" />
        <IconButton label="Delete" icon={Plus} tone="destructive" />
      </>,
    );
    expect([...container.querySelectorAll("button")].map((b) => b.className)).toEqual([
      "os-icon-btn",
      "os-icon-btn os-icon-btn--md",
      "os-icon-btn os-icon-btn--danger",
    ]);
  });

  it("is named by its label even when the tooltip says more", () => {
    const { container } = renderDom(<IconButton label="Undo" tooltip="Undo the last edit" icon={Plus} />);
    expect(container.querySelector("button")!.getAttribute("aria-label")).toBe("Undo");
  });

  it("shows a spinner and refuses clicks while pending", () => {
    const onClick = vi.fn();
    const { container } = renderDom(<IconButton label="Remove" icon={Plus} pending onClick={onClick} />);
    const button = container.querySelector("button")!;
    button.click();
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector(".animate-spin")).not.toBeNull();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("is a link when it opens a page", () => {
    const { container } = renderDom(
      <MemoryRouter>
        <IconLink label="Edit" icon={Plus} to="/edit" />
        <IconLink label="Site" icon={Plus} href="https://dali.website" target="_blank" />
      </MemoryRouter>,
    );
    const [inside, outside] = container.querySelectorAll("a");
    expect([inside.getAttribute("href"), inside.getAttribute("aria-label"), inside.className]).toEqual(["/edit", "Edit", "os-icon-btn"]);
    expect([outside.getAttribute("href"), outside.target]).toEqual(["https://dali.website", "_blank"]);
  });
});
