// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { FolderKanban } from "lucide-react";
import { ToastProvider } from "~/components/ui/toast";

const palette = vi.hoisted(() => ({ props: null as null | { portalNav?: { label: string; href: string }[]; open?: boolean } }));
const drawer = vi.hoisted(() => ({ props: null as null | { open?: boolean; allTasksLink?: boolean } }));

vi.mock("~/components/NotificationBell", () => ({
  useAttentionFeed: () => ({ tasks: [], items: [], projectTasks: [], totals: undefined }),
}));
vi.mock("~/components/AttentionPanel", () => ({
  TasksDrawer: (props: typeof drawer.props) => {
    drawer.props = props;
    return null;
  },
  attentionTotal: () => 3,
}));
vi.mock("~/components/CommandPalette", () => ({
  CommandPalette: (props: typeof palette.props) => {
    palette.props = props;
    return null;
  },
}));

import { LayoutPortalOS } from "../LayoutPortalOS";

vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mount(props: Record<string, unknown> = {}, path = "/portal") {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const router = createMemoryRouter(
    [
      {
        path: "*",
        Component: () => createElement(LayoutPortalOS, { user: { email: "ada@example.edu", firstName: "Ada" }, children: "page", ...props }),
      },
    ],
    { initialEntries: [path] },
  );
  act(() => root.render(createElement(ToastProvider, null, createElement(RouterProvider, { router }))));
}

const rail = () => container.querySelector("aside")!;
const button = (label: string, within: ParentNode = container) =>
  within.querySelector<HTMLButtonElement>(`button[aria-label^="${label}"]`);
const row = (text: string) => [...rail().querySelectorAll("button")].find((b) => b.textContent === text);
const click = (el: Element | null | undefined) => act(async () => void (el as HTMLElement).click());

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
});

describe("LayoutPortalOS", () => {
  it("has the page menu with Copy link, on phones too, and hands it to the palette", async () => {
    mount();
    const bar = container.querySelector("[data-page-bar]")!;
    expect(bar.parentElement!.className.split(" ")).not.toContain("hidden");
    await click(button("More actions", bar));
    expect([...document.body.querySelectorAll("[role=menuitem]")].map((r) => r.textContent)).toEqual([expect.stringMatching(/^Copy link/)]);
    expect(palette.props).toHaveProperty("onCopyLink");
  });

  it("offers Settings in the palette alongside the portal rows", () => {
    mount();
    const rows = palette.props?.portalNav?.map((r) => [r.label, r.href]);
    expect(rows).toContainEqual(["Settings", "/portal/settings"]);
    expect(rows).toContainEqual(["My applications", "/portal/applications"]);
  });

  it("lists the portal's rows in the member rail, with no section switcher or member shortcuts", () => {
    mount({}, "/portal/applications");
    for (const label of ["Home", "Calendar", "My applications", "Education"]) expect(row(label)).toBeDefined();
    expect(row("My applications")!.getAttribute("aria-current")).toBe("page");
    expect(button("Section:")).toBeNull();
    expect(button("Email", rail())).toBeNull();
  });

  it("names the page in the page bar, without Ask, Help or favorites", () => {
    mount({}, "/portal/education");
    const bar = container.querySelector("[data-page-bar]")!;
    expect(bar.querySelector("nav[aria-label=Breadcrumb]")!.textContent).toBe("Education");
    expect(bar.textContent).not.toMatch(/Ask|Help/);
    expect(button("Add this page to favorites")).toBeNull();
  });

  it("opens notifications from the bell, search from the box, and has Settings and Log out in the account menu", async () => {
    mount();
    await click(button("Notifications, 3", rail()));
    expect(drawer.props).toMatchObject({ open: true, allTasksLink: false });
    await click(button("Search", rail()));
    expect(palette.props?.open).toBe(true);
    await click(button("Account: Ada", rail()));
    const items = [...document.querySelectorAll("[role=menuitem]")].map((i) => i.textContent);
    expect(items).toEqual(["Settings", "Log out"]);
  });

  it("hides the sidebar, remembers it, and brings it back from the page bar", async () => {
    mount();
    await click(rail().querySelector("button[aria-label='Hide sidebar']"));
    expect(container.querySelector("aside")).toBeNull();
    expect(localStorage.getItem("dali:sidebar:collapsed")).toBe("1");
    await click(button("Show sidebar"));
    expect(container.querySelector("aside")).not.toBeNull();
  });

  it("hides and shows the sidebar with the shortcut its tooltip names", async () => {
    mount();
    const press = () => act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", metaKey: true })));
    await press();
    expect(container.querySelector("aside")).toBeNull();
    await press();
    expect(container.querySelector("aside")).not.toBeNull();
  });

  it("shows a partner's projects with their emoji, and the organization under the name", () => {
    mount({
      nav: [
        { label: "Home", href: "/partner", icon: FolderKanban },
        { label: "Trail Map", href: "/partner/projects/p1", icon: FolderKanban, emoji: "🥾" },
      ],
      homeHref: "/partner",
      settingsHref: "/partner/settings",
      subtitle: "Hood Museum",
    }, "/partner");
    expect(row("🥾Trail Map")).toBeDefined();
    expect(button("Account:", rail())!.textContent).toContain("Hood Museum");
  });

  it("lets a page's sticky parts stick to the window, under a header whose height it publishes", () => {
    mount({ children: createElement("p", { id: "page" }, "page") });
    const wrapper = container.querySelector("#page")!.parentElement!.className.split(" ");
    expect(wrapper).toContain("overflow-x-clip");
    expect(wrapper).not.toContain("overflow-x-hidden");
    expect(document.documentElement.style.getPropertyValue("--os-shell-header-h")).toBe("0px");
  });

  it("offers Show sidebar only where the sidebar can show", async () => {
    mount();
    await click(rail().querySelector("button[aria-label='Hide sidebar']"));
    expect(button("Show sidebar")!.closest(".hidden")!.className).toBe("hidden md:block");
  });

  it("opens the same rail in the phone drawer", async () => {
    mount();
    await click(button("Open navigation menu"));
    expect(container.querySelector("#os-portal-mobile-nav")!.textContent).toContain("My applications");
  });
});
