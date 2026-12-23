import { describe, it, expect } from "vitest";
import { isServableMediaKey, publicMediaUrl } from "../public-media";

describe("publicMediaUrl", () => {
  it("returns null for a pattern cover", () => {
    expect(publicMediaUrl("pattern:poster")).toBeNull();
  });

  it("keeps full URLs and routes keys through the media path", () => {
    expect(publicMediaUrl("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(publicMediaUrl("uploads/a.webp")).toContain("uploads%2Fa.webp");
    expect(publicMediaUrl(null)).toBeNull();
  });
});

describe("isServableMediaKey", () => {
  it.each([
    "uploads/avatars/u1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.webp",
    "uploads/project-images/p1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.png",
    "uploads/project-images/p1/media/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.mp4",
    "uploads/showcase/cmph9ru6e003rids9nitcloi8.png",
    "uploads/doc-images/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-figure.png",
    "uploads/doc-images/thumbs/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-figure.png",
  ])("serves %s", (key) => {
    expect(isServableMediaKey(key)).toBe(true);
  });

  it.each([
    "uploads/resumes/u1/cv.pdf",
    "uploads/payroll-imports/x.csv",
    "uploads/expense-receipts/u1/r",
    "uploads/expense-statements/s.csv",
    "uploads/email-attachments/a.pdf",
    "uploads/applications/q1/portfolio.pdf",
    "uploads/project-files/p1/deck.pdf",
    "uploads/drive-files/notes.pdf",
    "uploads/drive-downloads/x.zip",
    "uploads/whiteboard-images/x.png",
    "recordings/r1/mic/0/0000.pcm",
    "exports/expenses/u1/x.csv",
    "uploads/avatars/../resumes/u1/cv.pdf",
    "uploads/doc-images//x.png",
    "avatars/u1/x.png",
  ])("refuses %s", (key) => {
    expect(isServableMediaKey(key)).toBe(false);
  });
});
