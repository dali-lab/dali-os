// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider, useSearchParams } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/components/ui/floating", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/ui/floating")>()),
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
  Select: () => null,
  MultiSelect: () => null,
  Popover: () => null,
}));
vi.mock("~/forms/lib/page-size", () => ({ RESPONSES_PAGE_SIZE: 2 }));
vi.mock("~/components/os-chrome", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/os-chrome")>()),
  useOsChrome: () => ({ iconBtn: "" }),
}));

import { VersionResults } from "~/forms/components/VersionResults";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";

let root: Root;
let container: HTMLDivElement;
let router: ReturnType<typeof createMemoryRouter>;

const response = (id: string, name: string) => ({
  id,
  createdAt: "2026-05-20T10:00:00.000Z",
  edited: false,
  deleteBlocked: null,
  editBlocked: null,
  deleteEffects: [],
  name,
  email: null,
  slot: null,
  submitterIp: null,
  partnerApplication: null,
  rows: [],
});

const pageData = (page: number) => ({
  versionId: "v1",
  isPartnerApplicationForm: false,
  totalCount: 4,
  matchCount: 4,
  page,
  hasNext: page === 1,
  columns: [],
  hiddenColumns: [],
  slotOptions: [],
  filterQuestions: [],
  responses: page === 1 ? [response("s1", "Ada"), response("s2", "Bo")] : [response("s3", "Cy"), response("s4", "Di")],
});

function Results() {
  const [params] = useSearchParams();
  const page = Number(params.get("page") ?? 1);
  return createElement(VersionResults, { formId: "f1", versionNumber: 1, results: pageData(page) as never, lead: null });
}

async function mount(entry: string) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  router = createMemoryRouter(
    [
      {
        path: "/forms/edit/f1",
        element: createElement(
          ToastProvider,
          null,
          createElement(DialogProvider, null, createElement(SidePanelSlotProvider, null, createElement(Results))),
        ),
      },
    ],
    { initialEntries: [entry] },
  );
  await act(async () => root.render(createElement(RouterProvider, { router })));
  await act(async () => {});
}

const button = (label: string) =>
  [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label) as HTMLButtonElement;
const click = async (el: Element) => {
  await act(async () => (el as HTMLElement).click());
  await act(async () => {});
};
const search = () => new URLSearchParams(router.state.location.search);
const position = () => document.querySelector("aside [aria-live=polite]")?.textContent;

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("VersionResults response panel", () => {
  it("opens from a row and counts through every matching response", async () => {
    await mount("/forms/edit/f1");
    await click(container.querySelectorAll("tbody tr")[1]!);
    expect(search().get("side")).toBe("response:s2");
    expect(position()).toBe("2 of 4");
  });

  it("opens straight from a url naming a response", async () => {
    await mount("/forms/edit/f1?side=response:s1");
    expect(document.querySelector("aside h3")!.textContent).toBe("Ada");
    expect(button("Previous").disabled).toBe(true);
  });

  it("loads the next page at the last row and opens its first response", async () => {
    await mount("/forms/edit/f1?side=response:s2");
    await click(button("Next"));
    expect(search().get("page")).toBe("2");
    expect(search().get("side")).toBe("response:s3");
    expect(position()).toBe("3 of 4");
  });

  it("loads the previous page at the first row and opens its last response", async () => {
    await mount("/forms/edit/f1?page=2&side=response:s3");
    await click(button("Previous"));
    expect(search().has("page")).toBe(false);
    expect(search().get("side")).toBe("response:s2");
  });

  it("ends at the last response of the last page", async () => {
    await mount("/forms/edit/f1?page=2&side=response:s4");
    expect(button("Next").disabled).toBe(true);
  });
});
