// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const page = vi.hoisted(() => ({ write: vi.fn(async (_url: string, _opts?: unknown) => true) }));
vi.mock("~/drive/lib/page-link", async (orig) => ({ ...(await orig<object>()), writePageLink: page.write }));

import { ToastProvider } from "~/components/ui/toast";
import { COPY_PAGE_LINK_EVENT } from "~/drive/lib/page-link";
import { useCopyPageLink } from "../useCopyPageLink";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let copy: ReturnType<typeof useCopyPageLink>;
function Probe() {
  copy = useCopyPageLink();
  return null;
}

beforeEach(() => {
  page.write.mockReset().mockResolvedValue(true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<ToastProvider><Probe /></ToastProvider>));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("useCopyPageLink", () => {
  it("copies the open page and says so", async () => {
    await act(async () => copy());
    expect(page.write.mock.calls[0][0]).toContain(window.location.pathname);
    expect(document.body.textContent).toContain("Link copied");
  });

  it("shows the address when copying is refused", async () => {
    page.write.mockResolvedValue(false);
    await act(async () => copy({ url: "https://x.test/a" }));
    expect(document.body.textContent).toContain("Couldn't copy. https://x.test/a");
  });

  it("answers the shortcut's event, with its own address when it has one", async () => {
    await act(async () => void window.dispatchEvent(new CustomEvent(COPY_PAGE_LINK_EVENT, { detail: { url: "https://x.test/b", native: true } })));
    expect(page.write).toHaveBeenCalledWith("https://x.test/b", expect.objectContaining({ native: true }));
  });
});
