// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Sun } from "lucide-react";
import { Tabs } from "~/components/ui/Tabs";
import { useTabHref } from "~/hooks/useTabHref";
import { click, renderDom } from "~/test-utils/render";

function Page() {
  const { tabHref, openTab } = useTabHref("tab", ["status"]);
  return (
    <>
      <Tabs
        items={[
          { label: "One", icon: Sun, href: tabHref(null), active: true },
          { label: "Two", icon: Sun, href: tabHref("two") },
        ]}
      />
      <button onClick={() => openTab("two")}>go</button>
    </>
  );
}

function mount(at: string) {
  const router = createMemoryRouter([{ path: "/p", element: <Page /> }, { path: "/before", element: null }], {
    initialEntries: ["/before", at],
    initialIndex: 1,
  });
  return { router, ...renderDom(<RouterProvider router={router} />) };
}

const where = (r: ReturnType<typeof mount>["router"]) => r.state.location.pathname + r.state.location.search;

describe("useTabHref", () => {
  it("keeps the page's other params and drops the ones that belong to a tab", () => {
    const { container } = mount("/p?tab=two&term=26F&status=open");
    expect([...container.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/p?term=26F", "/p?tab=two&term=26F"]);
  });

  it.each(["a[href='/p?tab=two']", "button"])("adds a step to history, so Back returns to the tab before (%s)", async (target) => {
    const { container, router } = mount("/p");
    click(container.querySelector(target)!);
    expect(where(router)).toBe("/p?tab=two");
    await act(() => router.navigate(-1));
    expect(where(router)).toBe("/p");
  });

  it("adds nothing when that tab is already open", async () => {
    const { container, router } = mount("/p?tab=two");
    click(container.querySelector("button")!);
    await act(() => router.navigate(-1));
    expect(where(router)).toBe("/before");
  });
});
