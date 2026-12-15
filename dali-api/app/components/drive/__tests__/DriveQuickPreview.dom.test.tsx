// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { DriveQuickPreview } from "~/components/drive/DriveQuickPreview";
import { isPreviewable } from "~/components/drive/browser-items";
import type { DriveItem } from "~/drive/lib/drive.server";

const file = (over: Record<string, unknown> = {}) =>
  ({ type: "file", id: "f1", title: "Q3 report", parentFolderId: null, iconEmoji: null, updatedAt: new Date(), href: "/documents/file/f1", contentType: "application/pdf", ...over }) as DriveItem;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function show(item: DriveItem) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  await act(async () => {
    createRoot(container).render(createElement(DriveQuickPreview, { item, onClose: () => {} }));
  });
}
const q = (sel: string) => document.body.querySelector(sel);

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const signed = (kind: string) => fetchMock.mockResolvedValue({ ok: true, json: async () => ({ url: `https://signed.example/${kind}`, kind }) });

describe("isPreviewable", () => {
  it("goes by the stored content type, not the title", () => {
    expect(isPreviewable(file({ title: "Q3 report", contentType: "application/pdf" }))).toBe(true);
    expect(isPreviewable(file({ title: "photo.png", contentType: "application/zip" }))).toBe(false);
    expect(isPreviewable(file({ contentType: "image/jpeg" }))).toBe(true);
    expect(isPreviewable(file({ contentType: null }))).toBe(false);
  });

  it("is false for anything but a file", () => {
    expect(isPreviewable({ ...file(), type: "doc" } as unknown as DriveItem)).toBe(false);
  });
});

describe("DriveQuickPreview", () => {
  it("asks for the signed link when it opens and shows a PDF in a frame", async () => {
    signed("pdf");
    await show(file());
    expect(fetchMock).toHaveBeenCalledWith("/api/drive/preview?fileId=f1", { credentials: "include" });
    expect(q("iframe[title='Q3 report']")?.getAttribute("src")).toBe("https://signed.example/pdf");
  });

  it("shows an image with an img tag from the signed link", async () => {
    signed("image");
    await show(file({ title: "Photo", contentType: "image/png" }));
    expect(q("img[alt='Photo']")?.getAttribute("src")).toBe("https://signed.example/image");
  });

  it("falls back to Open when the link can't be made", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    await show(file());
    expect(document.body.textContent).toContain("No inline preview");
  });

  it("does not ask for a link for a type it can't show", async () => {
    await show(file({ contentType: "application/zip" }));
    expect(document.body.textContent).toContain("No inline preview");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is a modal dialog named by the file title, takes focus on open and gives it back on close", async () => {
    signed("pdf");
    const opener = document.body.appendChild(document.createElement("button"));
    opener.focus();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(DriveQuickPreview, { item: file(), onClose: () => {} }));
    });
    const dialog = q("[role='dialog']") as HTMLElement;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    const label = document.getElementById(dialog.getAttribute("aria-labelledby") ?? "");
    expect(label?.textContent).toBe("Q3 report");
    expect(dialog.contains(document.activeElement)).toBe(true);
    await act(async () => root.unmount());
    expect(document.activeElement).toBe(opener);
  });

  it("closes on Escape and on a click outside the card, not on a click inside it", async () => {
    signed("pdf");
    const onClose = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => {
      createRoot(container).render(createElement(DriveQuickPreview, { item: file(), onClose }));
    });
    const card = q("[data-testid='drive-quick-preview']") as HTMLElement;
    await act(async () => {
      card.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => {
      (q("[role='dialog']") as HTMLElement).dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("closes from the close button", async () => {
    signed("pdf");
    const onClose = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    await act(async () => {
      createRoot(container).render(createElement(DriveQuickPreview, { item: file(), onClose }));
    });
    await act(async () => {
      (q("[aria-label='Close preview']") as HTMLElement).click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
