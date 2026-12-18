// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Avatar } from "../Avatar";

vi.mock("~/components/presence/PresenceStatusProvider", () => ({
  useAvatarStatus: () => null,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount(photoUrl: string) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<Avatar name="Noor Haddad" photoUrl={photoUrl} />));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("Avatar photo fallback", () => {
  it("shows initials when the photo fails to load", () => {
    mount("https://broken.example/x.jpg");
    const img = container.querySelector("img")!;
    act(() => {
      img.dispatchEvent(new Event("error"));
    });
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("NH");
  });

  it("tries again when the photo url changes", () => {
    mount("https://broken.example/x.jpg");
    act(() => {
      container.querySelector("img")!.dispatchEvent(new Event("error"));
    });
    act(() => root.render(<Avatar name="Noor Haddad" photoUrl="https://ok.example/y.jpg" />));
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://ok.example/y.jpg");
  });
});
