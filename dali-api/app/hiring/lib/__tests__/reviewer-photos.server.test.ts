import { describe, it, expect, vi } from "vitest";

vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => true,
  getDownloadUrl: vi.fn(async (key: string) => `https://signed.example/${key}`),
}));

import { withReviewerPhotos } from "~/hiring/lib/reviewer-photos.server";

describe("withReviewerPhotos", () => {
  it("swaps the stored photo key for a signed link everywhere it appears", async () => {
    const [review] = await withReviewerPhotos([
      { id: "r1", cycleReviewer: { id: "cr1", user: { firstName: "Ada", photoUrl: "uploads/ada.png" } } },
    ]);
    expect(review).toEqual({
      id: "r1",
      cycleReviewer: { id: "cr1", user: { firstName: "Ada", photoUrl: "https://signed.example/uploads/ada.png" } },
      reviewerPhotoUrl: "https://signed.example/uploads/ada.png",
    });
    expect(JSON.stringify(review)).not.toContain('"uploads/');
  });

  it("leaves a review with no reviewer user as it is, with no photo", async () => {
    const [noUser, noReviewer] = await withReviewerPhotos([
      { id: "r1", cycleReviewer: { id: "cr1", user: null } },
      { id: "r2", cycleReviewer: null },
    ]);
    expect(noUser).toEqual({ id: "r1", cycleReviewer: { id: "cr1", user: null }, reviewerPhotoUrl: null });
    expect(noReviewer).toEqual({ id: "r2", cycleReviewer: null, reviewerPhotoUrl: null });
  });
});
