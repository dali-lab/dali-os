// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { currentTabSearch, ExportCsvLink, formViewOf, ResultsTabs, resultsViewParams } from "~/forms/components/ResultsControls";

let container: HTMLDivElement | undefined;
let root: Root | undefined;

const render = async (node: React.ReactElement) => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root!.render(node));
};
afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("resultsViewParams", () => {
  const from = (q: string) => new URLSearchParams(q);

  it("Questions drops every results param", () => {
    expect(resultsViewParams(from("tab=responses&version=2&q=a&a=k:answered"), "questions", 2).toString()).toBe("");
  });

  it("Summary drops the page and keeps the rest", () => {
    const next = resultsViewParams(from("tab=responses&version=2&page=3&q=ada"), "summary", 2);
    expect(next.get("tab")).toBe("summary");
    expect(next.get("page")).toBeNull();
    expect(next.get("version")).toBe("2");
    expect(next.get("q")).toBe("ada");
  });

  it("Responses keeps the version and drops the page", () => {
    const next = resultsViewParams(from("tab=summary&version=2&page=3&slot=Tue"), "responses", 2);
    expect(next.get("tab")).toBe("responses");
    expect(next.get("version")).toBe("2");
    expect(next.get("page")).toBeNull();
    expect(next.get("slot")).toBe("Tue");
  });

  it("fills in the tab and version when coming from Questions", () => {
    const next = resultsViewParams(from(""), "summary", 4);
    expect(next.get("tab")).toBe("summary");
    expect(next.get("version")).toBe("4");
  });
});

describe("form tab addresses", () => {
  const now = (q: string) => currentTabSearch(new URLSearchParams(q));

  it("reads each tab from its own address, and anything else as Questions", () => {
    const view = (q: string) => formViewOf(new URLSearchParams(q));
    expect(["", "tab=summary", "tab=responses", "tab=settings", "tab=nope"].map(view)).toEqual(["questions", "summary", "responses", "settings", "questions"]);
  });

  it("sends old addresses to the tab they opened, keeping the rest", () => {
    const old = (q: string) => Object.fromEntries(new URLSearchParams(now(q)!));
    expect(old("view=results&version=2")).toEqual({ version: "2", tab: "summary" });
    expect(old("view=results&show=responses&version=2&q=ada")).toEqual({ version: "2", q: "ada", tab: "responses" });
    expect(old("view=settings")).toEqual({ tab: "settings" });
  });

  it("leaves a current address alone", () => {
    expect(now("tab=responses&version=2")).toBeNull();
    expect(now("")).toBeNull();
  });
});

describe("ResultsTabs", () => {
  const version = { number: 3, responseCount: 49 };
  const show = (props: Parameters<typeof ResultsTabs>[0]) =>
    render(
      createElement(RouterProvider, {
        router: createMemoryRouter([{ path: "*", element: createElement(ResultsTabs, props) }]),
      }),
    );
  const views = () => [...container!.querySelectorAll("nav[aria-label='Form view'] a")];
  const settings = () => container!.querySelector("a[aria-label='Settings']")!;

  it("is only Questions and settings while a draft is open", async () => {
    await show({ view: "questions", version: null });
    expect(views().map((t) => t.textContent)).toEqual(["Questions"]);
    expect(settings().getAttribute("href")).toBe("/?tab=settings");
    expect(settings().getAttribute("aria-current")).toBeNull();
  });

  it("marks settings, and none of the views, while settings are open", async () => {
    await show({ view: "settings", version });
    expect(settings().getAttribute("aria-current")).toBe("page");
    expect(views().some((t) => t.getAttribute("aria-current"))).toBe(false);
  });

  it("is three link tabs, with a count on Responses", async () => {
    await show({ view: "summary", version });
    const tabs = views();
    expect(tabs.map((t) => t.textContent)).toEqual(["Questions", "Summary", "Responses49"]);
    expect(tabs.map((t) => t.getAttribute("aria-current"))).toEqual([null, "page", null]);
    expect(tabs[2].getAttribute("href")).toBe("/?tab=responses&version=3");
  });
});

describe("ExportCsvLink", () => {
  const link = () => container!.querySelector("a")!;

  it("reads Export when nothing narrows the file", async () => {
    await render(createElement(ExportCsvLink, { formId: "f1", versionNumber: 2, searchParams: new URLSearchParams() }));
    expect(link().textContent).toBe("Export");
    expect(link().getAttribute("href")).toBe("/forms/responses/f1/export.csv?version=2");
  });

  it("reads Export N and carries q, slot and answer filters when narrowed", async () => {
    await render(
      createElement(ExportCsvLink, {
        formId: "f1",
        versionNumber: 2,
        searchParams: new URLSearchParams("q=ada&slot=Tue&a=k:is:A"),
        matching: 7,
      }),
    );
    expect(link().textContent).toBe("Export 7");
    const href = new URL(link().getAttribute("href")!, "http://os.test");
    expect(href.searchParams.get("q")).toBe("ada");
    expect(href.searchParams.get("slot")).toBe("Tue");
    expect(href.searchParams.getAll("a")).toEqual(["k:is:A"]);
  });

  it("leaves the search out when the view has no search box", async () => {
    await render(
      createElement(ExportCsvLink, {
        formId: "f1",
        versionNumber: 2,
        searchParams: new URLSearchParams("q=ada"),
        search: false,
      }),
    );
    expect(link().getAttribute("href")).not.toContain("q=");
  });
});
