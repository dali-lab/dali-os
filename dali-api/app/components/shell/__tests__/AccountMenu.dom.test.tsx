// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { HelpCircle, Settings, UserRound } from "lucide-react";

const submitLogout = vi.fn();
vi.mock("~/lib/logout", () => ({ submitLogout: () => submitLogout() }));

import { AccountAvatar, TopBarAccountMenu } from "~/components/shell/AccountMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const items = [
  { url: "/profile", label: "Profile", icon: UserRound },
  { url: "/settings", label: "Settings", icon: Settings },
  { url: "/help", label: "Help", icon: HelpCircle },
];

function render(node: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));
}

function mountMenu(photoUrl: string | null = null) {
  const onOpen = vi.fn();
  render(
    <TopBarAccountMenu userName="Ada Lovelace" initials="AL" photoUrl={photoUrl} items={items} onOpen={onOpen} />,
  );
  return onOpen;
}

const trigger = () => container.querySelector<HTMLButtonElement>("button[aria-label='Account: Ada Lovelace']")!;
const rows = () => [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")];

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  submitLogout.mockReset();
});

describe("TopBarAccountMenu", () => {
  it("is a menu button, not a link to the profile", () => {
    mountMenu();
    expect(trigger().getAttribute("aria-haspopup")).toBe("menu");
    expect(container.querySelector("a[href='/profile']")).toBeNull();
    expect(rows()).toHaveLength(0);
  });

  it("has a 40px tap area", () => {
    mountMenu();
    expect(trigger().className).toContain("h-[40px]");
    expect(trigger().className).toContain("w-[40px]");
  });

  it("lists every account entry and Log out, the same as the sidebar menu", () => {
    mountMenu();
    act(() => trigger().click());
    expect(rows().map((r) => r.textContent)).toEqual(["Profile", "Settings", "Help", "Log out"]);
  });

  it("opens the chosen page and closes", () => {
    const onOpen = mountMenu();
    act(() => trigger().click());
    act(() => rows()[1].click());
    expect(onOpen).toHaveBeenCalledWith({ url: "/settings", label: "Settings" });
    expect(rows()).toHaveLength(0);
  });

  it("logs out with a POST", () => {
    const onOpen = mountMenu();
    act(() => trigger().click());
    act(() => rows()[3].click());
    expect(submitLogout).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("shows the photo when there is one", () => {
    mountMenu("https://example.com/ada.jpg");
    expect(trigger().querySelector("img")?.getAttribute("src")).toBe("https://example.com/ada.jpg");
  });
});

describe("AccountAvatar", () => {
  it("falls back to initials on the accent fill", () => {
    render(<AccountAvatar initials="AL" />);
    const span = container.querySelector("span")!;
    expect(span.textContent).toBe("AL");
    expect(span.className).toContain("bg-os-accent");
    expect(span.className).toContain("text-os-on-accent");
    expect(span.className).toContain("rounded-full");
  });

  it("is a circle photo when there is one", () => {
    render(<AccountAvatar initials="AL" photoUrl="https://example.com/ada.jpg" />);
    const img = container.querySelector("img")!;
    expect(img.className).toContain("rounded-full");
    expect(container.textContent).toBe("");
  });
});
