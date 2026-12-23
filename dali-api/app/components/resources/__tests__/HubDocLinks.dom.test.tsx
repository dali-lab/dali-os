// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { RouterProvider, createMemoryRouter } from "react-router";
import { renderDom } from "~/test-utils/render";
import { HubDocLinkScope } from "../HubDocLinks";

function mount(editing: boolean) {
  const router = createMemoryRouter(
    [
      {
        path: "/resources/h1",
        element: (
          <HubDocLinkScope hubId="h1" docIds={["a"]} editing={editing}>
            <a href="/documents/a">in hub</a>
            <a href="/documents/z">elsewhere</a>
            <a href="https://os.example.edu/documents/a">absolute</a>
            <div data-content-type="component">
              <a href="https://os.example.edu/documents/a" target="_blank">card</a>
            </div>
          </HubDocLinkScope>
        ),
      },
      { path: "/resources/h1/docs/a", element: <p>doc view</p> },
    ],
    { initialEntries: ["/resources/h1"] },
  );
  const view = renderDom(<RouterProvider router={router} />);
  return { router, ...view };
}

const press = (el: Element, init: MouseEventInit = {}) =>
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init }));
const anchor = (c: HTMLElement, text: string) => [...c.querySelectorAll("a")].find((a) => a.textContent === text)!;

describe("HubDocLinkScope", () => {
  it("opens a hub doc link inside the hub when reading", async () => {
    const { router, container } = mount(false);
    const notPrevented = press(anchor(container, "in hub"));
    await new Promise((r) => setTimeout(r, 0));
    expect(notPrevented).toBe(false);
    expect(router.state.location.pathname).toBe("/resources/h1/docs/a");
  });

  it("opens an absolute link to a hub doc inside the hub", async () => {
    const { router, container } = mount(false);
    press(anchor(container, "absolute"));
    await new Promise((r) => setTimeout(r, 0));
    expect(router.state.location.pathname).toBe("/resources/h1/docs/a");
  });

  it("leaves links to other docs alone", () => {
    const { container } = mount(false);
    expect(press(anchor(container, "elsewhere"))).toBe(true);
  });

  it("leaves a modified click to the browser when reading", () => {
    const { container } = mount(false);
    expect(press(anchor(container, "in hub"), { metaKey: true })).toBe(true);
  });

  it("keeps a plain click for editing the link while editing", () => {
    const { container } = mount(true);
    expect(press(anchor(container, "in hub"))).toBe(true);
  });

  it("follows the link inside the hub on a modified click while editing", async () => {
    const { router, container } = mount(true);
    press(anchor(container, "in hub"), { metaKey: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(router.state.location.pathname).toBe("/resources/h1/docs/a");
  });

  it("opens a card link to a hub doc inside the hub on a plain click while editing", async () => {
    const { router, container } = mount(true);
    expect(press(anchor(container, "card"))).toBe(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(router.state.location.pathname).toBe("/resources/h1/docs/a");
  });

  it("leaves a modified click on a card link to the browser", () => {
    const { container } = mount(true);
    expect(press(anchor(container, "card"), { metaKey: true })).toBe(true);
  });
});
