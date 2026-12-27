import { describe, it, expect, vi } from "vitest";

const s3 = vi.hoisted(() => ({ configured: true }));
vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => s3.configured,
  getDownloadUrl: vi.fn(async (key: string) => `signed:${key}`),
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (v: string | null) => (v ? `signed:${v}` : null)) }));

import { externalImageUrl, resolveProjectCover, resolveProjectCoverThumb } from "../project-cover.server";
import { projectCoverThumbKey } from "../project-cover";

describe("project cover helpers", () => {
  it("hides pattern covers from external clients and keeps the field shape", () => {
    expect(externalImageUrl("pattern:poster?c=plum")).toBeNull();
    expect(externalImageUrl("uploads/a.webp")).toBe("uploads/a.webp");
    expect(externalImageUrl("https://x.example/a.png")).toBe("https://x.example/a.png");
    expect(externalImageUrl(null)).toBeNull();
    expect(externalImageUrl(undefined)).toBeNull();
  });

  it("passes a pattern through for in-app cards and signs everything else", async () => {
    expect(await resolveProjectCover("pattern:poster")).toBe("pattern:poster");
    expect(await resolveProjectCover("uploads/a.webp")).toBe("signed:uploads/a.webp");
    expect(await resolveProjectCover(null)).toBeNull();
  });

  it("signs the small copy next to an uploaded cover", async () => {
    s3.configured = true;
    expect(await resolveProjectCoverThumb("uploads/project-images/p1/c.jpg")).toBe(
      "signed:uploads/project-images/p1/thumbs/c.jpg",
    );
  });

  it("has no small copy for patterns, outside links, showcase media or a missing bucket", async () => {
    s3.configured = true;
    expect(await resolveProjectCoverThumb("pattern:poster")).toBeNull();
    expect(await resolveProjectCoverThumb("https://x.example/a.png")).toBeNull();
    expect(await resolveProjectCoverThumb("uploads/project-images/p1/media/m.jpg")).toBeNull();
    expect(await resolveProjectCoverThumb(null)).toBeNull();
    s3.configured = false;
    expect(await resolveProjectCoverThumb("uploads/project-images/p1/c.jpg")).toBeNull();
  });

  it("puts a cover's small copy in a thumbs folder beside it", () => {
    expect(projectCoverThumbKey("uploads/project-images/p1/c.webp")).toBe("uploads/project-images/p1/thumbs/c.webp");
    expect(projectCoverThumbKey("uploads/project-images/p1/thumbs/c.webp")).toBeNull();
    expect(projectCoverThumbKey("project-images/p1/c.webp")).toBeNull();
    expect(projectCoverThumbKey("uploads/doc-images/c.webp")).toBeNull();
  });
});
