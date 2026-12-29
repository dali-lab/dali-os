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

const TYPES: Record<string, string> = { pdf: "application/pdf", image: "image/png", video: "video/mp4" };
const signed = (kind: string) => fetchMock.mockResolvedValue({ ok: true, json: async () => ({ url: `https://signed.example/${kind}`, kind, contentType: TYPES[kind] }) });

describe("isPreviewable", () => {
  it("goes by the stored content type, not the title", () => {
    expect(isPreviewable(file({ title: "Q3 report", contentType: "application/pdf" }))).toBe(true);
    expect(isPreviewable(file({ title: "photo.png", contentType: "application/zip" }))).toBe(false);
    expect(isPreviewable(file({ contentType: "image/jpeg" }))).toBe(true);
    expect(isPreviewable(file({ contentType: null }))).toBe(false);
    for (const contentType of ["video/mp4", "audio/mpeg", "text/csv", "text/markdown"]) {
      expect(isPreviewable(file({ contentType }))).toBe(true);
    }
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

  it("plays a video, and offers no fullscreen button inside the dialog", async () => {
    signed("video");
    await show(file({ title: "Demo", contentType: "video/mp4" }));
    expect(q("video")?.getAttribute("src")).toBe("https://signed.example/video");
    expect(q("[aria-label='Fullscreen']")).toBeNull();
  });

  it("shows a renamed CSV as a table", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.startsWith("/api/drive/preview")
        ? { ok: true, json: async () => ({ url: "https://signed.example/csv", kind: "text", contentType: "text/csv" }) }
        : new Response("Name,Total\nPens,4\n"),
    );
    await show(file({ title: "Budget", contentType: "text/csv" }));
    await vi.waitFor(() => expect(q("table")?.textContent).toBe("NameTotalPens4"));
  });

  it("falls back to the drawing and Open when the link can't be made", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({}) });
    await show(file());
    expect(q("[data-testid='drawn-preview']")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/no .*preview/i);
  });

  it("does not ask for a link for a type it can't show", async () => {
    await show(file({ contentType: "application/zip" }));
    expect(q("[data-testid='drawn-preview']")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/no .*preview/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("draws a document, form or file it can't show, and keeps the icon for a folder", async () => {
    const shown = async (over: Record<string, unknown>) => {
      document.body.innerHTML = "";
      await show(file(over));
      return q("[data-testid='drawn-preview']") !== null;
    };
    expect(await shown({ title: "Kickoff.pptx", contentType: "application/vnd.ms-powerpoint" })).toBe(true);
    expect(await shown({ type: "doc", isSlides: true })).toBe(true);
    expect(await shown({ type: "form" })).toBe(true);
    expect(await shown({ type: "folder" })).toBe(false);
    expect(q("[data-testid='drive-quick-preview'] svg")).not.toBeNull();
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
