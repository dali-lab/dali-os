// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { HUB_TRANSITION, HubCard } from "../HubCard";
import { HubHeader } from "../HubHeader";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
async function mount(element: React.ReactNode) {
  const router = createMemoryRouter(
    [
      { path: "/resources", element },
      { path: "/resources/:id", element: <p>hub page</p> },
    ],
    { initialEntries: ["/resources"] },
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<RouterProvider router={router} />));
}
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const card = () => host.querySelector<HTMLAnchorElement>('a[href="/resources/h1"]')!;
const cardEl = <HubCard cover={null} title="Design hub" description="Figma and critique" href="/resources/h1" />;

describe("hub card", () => {
  it("doesn't name its parts for a view transition while resting", async () => {
    await mount(cardEl);
    expect(host.querySelector("article")!.style.viewTransitionName).toBe("");
    expect(host.querySelector("h2")!.style.viewTransitionName).toBe("");
    expect(host.querySelector("article")!.className).not.toContain("hub-card-launching");
  });

  it("presses on a plain click", async () => {
    await mount(<div onClickCapture={(e) => e.preventDefault()}>{cardEl}</div>);
    await act(async () => card().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
    expect(host.querySelector("article")!.className).toContain("hub-card-launching");
  });

  it("wears the color picked for the hub, and says when it is a draft", async () => {
    await mount(<HubCard cover="pattern:poster?c=plum" title="Design hub" description="Figma" href="/resources/h1" draft />);
    expect(host.querySelector("article")!.style.backgroundColor).toBe("var(--art-plum)");
    expect(host.textContent).toContain("Draft");
  });

  it("doesn't launch when opening in a new tab", async () => {
    await mount(<div onClickCapture={(e) => e.preventDefault()}>{cardEl}</div>);
    await act(async () =>
      card().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, metaKey: true })),
    );
    expect(host.querySelector("article")!.className).not.toContain("hub-card-launching");
  });
});

describe("hub header", () => {
  const header = (published = false) => (
    <HubHeader title="Design hub" description="Figma and critique" coverUrl={null} published={published} />
  );

  it("names the band, title and cover so a clicked card morphs into them", async () => {
    await mount(header());
    expect(host.querySelector<HTMLElement>('[data-testid="hub-band"]')!.style.viewTransitionName).toBe(HUB_TRANSITION.band);
    expect(host.querySelector("h1")!.style.viewTransitionName).toBe(HUB_TRANSITION.title);
    const names = [...host.querySelectorAll<HTMLElement>("[style]")].map((el) => el.style.viewTransitionName);
    expect(names).toContain(HUB_TRANSITION.cover);
  });

  it("shows no domain line", async () => {
    await mount(header());
    expect(host.textContent).not.toContain("Lab-wide");
    expect(host.querySelectorAll("header p")).toHaveLength(1);
  });

  it("rises its description and draft chip in one after another", async () => {
    await mount(header());
    const delays = [...host.querySelectorAll<HTMLElement>(".hub-rise")].map((el) => el.style.getPropertyValue("--hub-delay"));
    expect(delays).toEqual(["120ms", "220ms"]);
  });

  it("has no back link, since the breadcrumb already leads to Resources", async () => {
    await mount(header());
    expect(host.querySelector("a")).toBeNull();
  });
});
