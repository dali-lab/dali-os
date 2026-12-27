// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
const { LabSiteBar } = await import("../LabSiteBar");

const URL = "https://os.example/lab-site/s1/";
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("shows the link, copies it, and opens it in a new tab", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  await act(async () => root.render(<LabSiteBar url={URL} status="saved" />));
  expect(container.textContent).toContain(URL);
  const open = container.querySelector("a")!;
  expect([open.href, open.target]).toEqual([URL, "_blank"]);
  await act(async () => container.querySelector<HTMLButtonElement>("button[aria-label='Copy link']")!.click());
  expect(writeText).toHaveBeenCalledWith(URL);
  expect(toast.success).toHaveBeenCalled();
});

it("has nothing to open until there is a link", async () => {
  await act(async () => root.render(<LabSiteBar url={null} status="saving" />));
  expect(container.querySelector("a")).toBeNull();
  expect(container.textContent).toBe("Getting your link…");
});

it.each([null, URL])("says when it is offline (link: %s)", async (url) => {
  await act(async () => root.render(<LabSiteBar url={url} status="offline" />));
  expect(container.textContent).toContain("Offline. Retrying…");
});
