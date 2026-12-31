// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { FilePreview } from "~/components/FilePreview";
import { MAX_TABLE_ROWS } from "~/lib/parse-table";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();

beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function show(fileName: string, props: Partial<ComponentProps<typeof FilePreview>> = {}) {
  const element = createElement(FilePreview, { previewUrl: "https://s3.example/f", downloadUrl: "/download", fileName, ...props });
  await act(async () => root.render(createElement(RouterProvider, { router: createMemoryRouter([{ path: "/", element }]) })));
}
const q = (sel: string) => container.querySelector(sel);
const settled = (check: () => void) => vi.waitFor(async () => {
  await act(async () => {});
  check();
});

describe("FilePreview", () => {
  it("shows a CSV as a table with its first row as column headers", async () => {
    fetchMock.mockResolvedValue(new Response("Name,Total\nPens,4\n"));
    await show("budget.csv", { contentType: "application/octet-stream" });
    await settled(() => expect(q("table")).not.toBeNull());
    expect([...container.querySelectorAll("th[scope='col']")].map((th) => th.textContent)).toEqual(["Name", "Total"]);
    expect([...container.querySelectorAll("td")].map((td) => td.textContent)).toEqual(["Pens", "4"]);
    expect(container.textContent).not.toContain("Showing the first");
  });

  it("says so when a CSV has more rows than it shows", async () => {
    fetchMock.mockResolvedValue(new Response("h\n" + "x\n".repeat(MAX_TABLE_ROWS + 5)));
    await show("big.csv");
    await settled(() => expect(container.textContent).toContain(`Showing the first ${MAX_TABLE_ROWS} rows. Download the file to see the rest.`));
  });

  it("formats Markdown and leaves raw HTML in it inert", async () => {
    fetchMock.mockResolvedValue(new Response("# Plan\n\n- **one**\n\n<script>alert(1)</script><img src=x onerror=alert(1)>"));
    await show("plan.md");
    await settled(() => expect(q("h1")?.textContent).toBe("Plan"));
    expect(q("li strong")?.textContent).toBe("one");
    expect(q("script")).toBeNull();
    expect(q("img")).toBeNull();
  });

  it("falls back to the plain frame when the file can't be read", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await show("plan.md");
    await settled(() => expect(q("iframe")?.getAttribute("src")).toBe("https://s3.example/f"));
  });

  it("says when a file is empty", async () => {
    fetchMock.mockResolvedValue(new Response(""));
    await show("empty.csv");
    await settled(() => expect(container.textContent).toContain("This file is empty."));
  });

  it("frames plain text and PDFs without reading them", async () => {
    await show("notes.txt");
    expect(q("iframe[title='notes.txt']")).not.toBeNull();
    await show("scan.pdf", { contentType: "application/octet-stream" });
    expect(q("iframe[title='scan.pdf']")).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the drawing and a download for a type it can't show", async () => {
    await show("deck.pptx");
    expect(q("a[href='/download']")?.textContent).toBe("Download");
    expect(container.textContent).not.toMatch(/no .*preview/i);
    expect(q("[data-testid='drawn-preview']")?.textContent).toContain("PPTX");
  });

  it("goes fullscreen only where allowed", async () => {
    await show("notes.txt");
    expect(q("[aria-label='Fullscreen']")).not.toBeNull();
    await show("notes.txt", { canFullscreen: false });
    expect(q("[aria-label='Fullscreen']")).toBeNull();
  });
});
