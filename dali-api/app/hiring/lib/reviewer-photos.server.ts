import { resolvePhotoUrl } from "~/lib/photo";

type ReviewWithReviewer = {
  cycleReviewer?: { user?: { photoUrl?: string | null } | null } | null;
};

export async function withReviewerPhotos<R extends ReviewWithReviewer>(
  reviews: R[],
): Promise<(R & { reviewerPhotoUrl: string | null })[]> {
  return Promise.all(
    reviews.map(async (r) => {
      const reviewerPhotoUrl = await resolvePhotoUrl(r.cycleReviewer?.user?.photoUrl);
      const cycleReviewer = r.cycleReviewer?.user
        ? { ...r.cycleReviewer, user: { ...r.cycleReviewer.user, photoUrl: reviewerPhotoUrl } }
        : r.cycleReviewer;
      return { ...r, cycleReviewer, reviewerPhotoUrl };
    }),
  );
}
