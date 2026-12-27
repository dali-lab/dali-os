// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";
import { Avatar } from "../Avatar";

vi.mock("~/components/presence/PresenceStatusProvider", () => ({ useAvatarStatus: () => null }));

const fail = (container: HTMLElement) =>
  act(() => void container.querySelector("img")!.dispatchEvent(new Event("error")));

describe("Avatar photo fallback", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows initials when the photo fails, and tries again when the photo changes", () => {
    const { container, rerender } = renderDom(<Avatar name="Noor Haddad" photoUrl="/gone.jpg" />);
    expect(container.textContent).toBe("");
    fail(container);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("NH");
    rerender(<Avatar name="Noor Haddad" photoUrl="/new.jpg" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/new.jpg");
  });

  it("uses one letter at the small sizes", () => {
    const { container } = renderDom(<Avatar name="Noor Haddad" size="xs" photoUrl="/gone.jpg" />);
    fail(container);
    expect(container.textContent).toBe("N");
  });

  it("catches a photo that failed before the page became interactive", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(0);
    const { container } = renderDom(<Avatar name="Noor Haddad" photoUrl="/gone.jpg" />);
    expect(container.textContent).toBe("NH");
  });
});
