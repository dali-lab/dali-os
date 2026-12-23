import { getObjectWithMetadata, isS3Configured } from "~/lib/s3.server";

const OFFERING_COVER_PREFIX = "uploads/offering-covers/";
const IMAGE_TYPES: Record<string, string> = { png: "png", jpg: "jpeg", jpeg: "jpeg", webp: "webp", gif: "gif" };

export const isUploadedCover = (value: string) => value.startsWith(OFFERING_COVER_PREFIX);

/** An uploaded cover as a data URI. Null for any other cover, or a photo that no longer exists. */
export async function uploadedCoverDataUri(coverUrl: string | null): Promise<string | null> {
  if (!coverUrl || !isUploadedCover(coverUrl) || !isS3Configured()) return null;
  const type = IMAGE_TYPES[coverUrl.split(".").pop()!.toLowerCase()];
  const photo = type ? await getObjectWithMetadata(coverUrl) : null;
  return photo && `data:image/${type};base64,${photo.body.toString("base64")}`;
}
