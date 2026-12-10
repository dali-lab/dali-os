import { beforeEach, describe, expect, it, vi } from "vitest";

const s3 = vi.hoisted(() => ({ configured: true }));
vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => s3.configured,
  getDownloadUrl: vi.fn(async (key: string) => `signed:${key}`),
}));

import { getDownloadUrl } from "~/lib/s3.server";
import { resolveStoryCover } from "../story-cover.server";

const RAW = "/api/upload/raw?key=uploads%2Fdoc-images%2Fu1-head.jpeg";

beforeEach(() => {
  vi.clearAllMocks();
  s3.configured = true;
});

describe("resolveStoryCover", () => {
  it("signs an uploaded cover and its small copy directly", async () => {
    expect(await resolveStoryCover(RAW)).toEqual({
      coverImageUrl: "signed:uploads/doc-images/u1-head.jpeg",
      coverThumbUrl: "signed:uploads/doc-images/thumbs/u1-head.jpeg",
    });
  });

  it("leaves an outside image or no cover as it is", async () => {
    expect(await resolveStoryCover("https://example.com/a.png")).toEqual({
      coverImageUrl: "https://example.com/a.png",
      coverThumbUrl: null,
    });
    expect(await resolveStoryCover(null)).toEqual({ coverImageUrl: null, coverThumbUrl: null });
    expect(getDownloadUrl).not.toHaveBeenCalled();
  });

  it("never signs a key outside uploads/ or under a reserved prefix", async () => {
    for (const key of ["secrets/a.png", "uploads/resumes/a.png", "uploads/doc-images/../resumes/a.png"]) {
      const src = `/api/upload/raw?key=${encodeURIComponent(key)}`;
      expect(await resolveStoryCover(src)).toEqual({ coverImageUrl: src, coverThumbUrl: null });
    }
    expect(getDownloadUrl).not.toHaveBeenCalled();
  });

  it("keeps the redirect link when storage isn't configured", async () => {
    s3.configured = false;
    expect(await resolveStoryCover(RAW)).toEqual({ coverImageUrl: RAW, coverThumbUrl: null });
  });
});
