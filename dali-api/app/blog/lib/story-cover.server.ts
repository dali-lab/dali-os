import { editorImageKey, editorThumbKey } from "~/components/doc/upload";
import { isReservedUploadKey } from "~/lib/file-validation";
import { getDownloadUrl, isS3Configured } from "~/lib/s3.server";

const COVER_URL_WINDOW_S = 3600;

/** Direct links to an uploaded story cover and its small copy, so the page skips the redirect through /api/upload/raw. */
export async function resolveStoryCover(
  src: string | null,
): Promise<{ coverImageUrl: string | null; coverThumbUrl: string | null }> {
  const key = src ? editorImageKey(src) : null;
  if (!key || !key.startsWith("uploads/") || isReservedUploadKey(key) || !isS3Configured()) {
    return { coverImageUrl: src, coverThumbUrl: null };
  }
  const thumbKey = editorThumbKey(key);
  const [coverImageUrl, coverThumbUrl] = await Promise.all([
    getDownloadUrl(key, { cacheFor: COVER_URL_WINDOW_S }),
    thumbKey ? getDownloadUrl(thumbKey, { cacheFor: COVER_URL_WINDOW_S }) : null,
  ]);
  return { coverImageUrl, coverThumbUrl };
}
