import { resolvePhotoUrl } from "~/lib/photo";
import { getDownloadUrl, isS3Configured } from "~/lib/s3.server";
import { projectCoverThumbKey } from "./project-cover";

const isPattern = (value: string | null | undefined): value is string => !!value && value.startsWith("pattern:");

export const externalImageUrl = (value: string | null | undefined): string | null =>
  isPattern(value) ? null : (value ?? null);

export async function resolveProjectCover(value: string | null | undefined): Promise<string | null> {
  return isPattern(value) ? value : resolvePhotoUrl(value);
}

const THUMB_URL_WINDOW_S = 3600;

/** A link to an uploaded cover's small copy, which may not exist; null for any other cover. */
export async function resolveProjectCoverThumb(value: string | null | undefined): Promise<string | null> {
  const key = value && isS3Configured() ? projectCoverThumbKey(value) : null;
  return key ? getDownloadUrl(key, { cacheFor: THUMB_URL_WINDOW_S }) : null;
}
