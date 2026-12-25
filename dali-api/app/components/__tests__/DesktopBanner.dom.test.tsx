// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { DesktopBanner } from "~/components/DesktopBanner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function mount(shown = true) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(DesktopBanner, { shown }));
  });
}

beforeEach(() => {
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh) Chrome/120");
  window.localStorage.clear();
  document.cookie = "dali_desktop_banner=; Max-Age=0; Path=/";
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as { __DALI_DESKTOP?: unknown }).__DALI_DESKTOP;
  vi.restoreAllMocks();
});

describe("DesktopBanner", () => {
  it("renders nothing inside the desktop app", async () => {
    (window as { __DALI_DESKTOP?: unknown }).__DALI_DESKTOP = { version: "1.0.0" };
    await mount();
    expect(container.textContent).toBe("");
    expect(document.cookie).toContain("dali_desktop_banner=0");
  });

  it("explains the app and offers Download up front", async () => {
    await mount();
    expect(container.textContent).toContain("Get the DALI OS desktop app for tabs and native notifications.");
    expect(container.querySelector('a[href="/download"]')?.textContent).toContain("Download");
    expect(container.textContent).toContain("Open in app");
  });

  it("is in the page the server sends, so nothing moves down once it loads", () => {
    expect(renderToString(createElement(DesktopBanner, { shown: true }))).toContain("Get the DALI OS desktop app");
    expect(renderToString(createElement(DesktopBanner, { shown: false }))).toBe("");
  });

  it("never comes in later when the server left it out", async () => {
    await mount(false);
    expect(container.textContent).toBe("");
  });

  it("tells the server it was closed", async () => {
    await mount();
    await act(async () => container.querySelector<HTMLButtonElement>("button[aria-label]")!.click());
    expect(container.textContent).toBe("");
    expect(document.cookie).toContain("dali_desktop_banner=0");
  });

  it("stays hidden for someone who closed it before the cookie", async () => {
    window.localStorage.setItem("dali:desktop-banner:dismissed", "1");
    await mount();
    expect(container.textContent).toBe("");
  });
});
