// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider } from "~/components/shell/page-bar-slot";
import { HelpButton } from "../HelpButton";
import HelpPanel from "~/components/side-panel/HelpPanel";
import { useSidePanel } from "~/components/side-panel/use-side-panel";
import { resetPageHelpIndexCache } from "../use-page-help";
import { getKeptSidePanel, setKeptSidePanel } from "~/lib/side-panel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INDEX = {
  articles: [
    { slug: "getting-started", title: "Getting started", paths: ["/"] },
    { slug: "forms", title: "Forms", paths: ["/forms", "/drive"] },
    { slug: "drive", title: "Using Drive", paths: ["/drive", "/drive/templates"] },
  ],
};
const ARTICLES: Record<string, object> = {
  drive: { slug: "drive", title: "Using Drive", summary: "Find things.", body: "## Browse and search\n\nColumns.", url: "/help/articles/drive" },
  "getting-started": { slug: "getting-started", title: "Getting started", summary: "", body: "Hi.", url: "/help/articles/getting-started" },
  forms: { slug: "forms", title: "Forms", summary: "Build forms.", body: "Questions.", url: "/help/articles/forms" },
};

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();

function Shell() {
  const { panel, close } = useSidePanel();
  return (
    <PageBarSlotProvider>
      <OverflowMenu />
      <HelpButton />
      {panel?.type === "help" && <HelpPanel key={panel.id} panel={panel} onClose={close} />}
    </PageBarSlotProvider>
  );
}

async function mount(path: string) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Shell />
      </MemoryRouter>,
    ),
  );
}

const helpButton = () => Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Help");
const click = (el: Element) => act(async () => (el as HTMLElement).click());

beforeEach(() => {
  resetPageHelpIndexCache();
  setKeptSidePanel(null);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) => {
    if (url === "/api/help/pages") return Response.json(INDEX);
    const slug = /\/api\/help\/articles\/(.+)$/.exec(url)?.[1] ?? "";
    return ARTICLES[slug] ? Response.json(ARTICLES[slug]) : Response.json({ error: "Not found" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("HelpButton", () => {
  it("is hidden on a page no article describes", async () => {
    await mount("/rooms");
    expect(helpButton()).toBeUndefined();
  });

  it("is hidden on Help itself", async () => {
    await mount("/help/articles/drive");
    expect(helpButton()).toBeUndefined();
  });

  it("is a row in the page menu on phones instead of a button", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width"), addEventListener() {}, removeEventListener() {} }));
    await mount("/drive");
    expect(helpButton()).toBeUndefined();
    await click(container.querySelector('[aria-label="More actions"]')!);
    const row = Array.from(document.querySelectorAll('[role="menuitem"]')).find((r) => r.textContent === "Help")!;
    await click(row);
    expect(container.querySelector("h1")?.textContent).toBe("Using Drive");
  });

  it("opens the most specific article beside the page and closes it again", async () => {
    await mount("/drive");
    const button = helpButton()!;
    expect(button.getAttribute("aria-pressed")).toBe("false");
    await click(button);
    expect(getKeptSidePanel()?.panel).toBe("help:drive");
    expect(helpButton()!.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("h1")?.textContent).toBe("Using Drive");
    expect(container.querySelector("h2")?.textContent).toBe("Browse and search");
    await click(helpButton()!);
    expect(getKeptSidePanel()).toBeNull();
    expect(container.querySelector("h1")).toBeNull();
  });
});

describe("HelpPanel", () => {
  it("links to the full article and lists the page's other articles, which open in the panel", async () => {
    await mount("/drive");
    await click(helpButton()!);
    const full = Array.from(container.querySelectorAll("a")).find((a) => a.textContent === "Open in Help")!;
    expect(full.getAttribute("href")).toBe("/help/articles/drive");
    const more = container.querySelector('nav[aria-label="More about this page"]')!;
    expect(Array.from(more.querySelectorAll("button")).map((b) => b.textContent)).toEqual(["Forms"]);
    await click(more.querySelector("button")!);
    expect(getKeptSidePanel()?.panel).toBe("help:forms");
    expect(container.querySelector("h1")?.textContent).toBe("Forms");
    expect(
      Array.from(container.querySelector('nav[aria-label="More about this page"]')!.querySelectorAll("button")).map((b) => b.textContent),
    ).toEqual(["Using Drive"]);
  });

  it("closes the panel when the full article opens", async () => {
    await mount("/drive");
    await click(helpButton()!);
    await click(Array.from(container.querySelectorAll("a")).find((a) => a.textContent === "Open in Help")!);
    expect(getKeptSidePanel()).toBeNull();
  });

  it("says so when the viewer can't open the article", async () => {
    setKeptSidePanel({ type: "help", id: "core-only" });
    await mount("/drive");
    expect(container.textContent).toContain("This article isn't available.");
  });

  it("leaves out the footer when no other article describes the page", async () => {
    await mount("/");
    await click(helpButton()!);
    expect(container.querySelector("h1")?.textContent).toBe("Getting started");
    expect(container.querySelector('nav[aria-label="More about this page"]')).toBeNull();
  });
});
