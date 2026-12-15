// Media upload pipeline for the doc editor — same flow as the legacy
// app/components/editor/image.ts (which dies with the TipTap stack): presign →
// direct S3 POST → insert the STABLE session-authed redirect URL, never a
// presigned URL (those expire) and never base64 (bloats every Yjs update).
//
// BlockNote routes all media uploads (image, file, video) through the single
// editor `uploadFile` callback — uploadEditorImage handles all three.

import { GALLERY_THUMB_WIDTH, galleryDisplaySize, scaledGalleryCopy } from "~/community/lib/gallery";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from "~/lib/file-validation";
import { formatBytes, newUploadKey, uploadFileToS3AtKey } from "~/lib/upload-client";

export const IMAGE_UPLOAD_ACCEPT = "image/*";
const UPLOAD_KEY_PREFIX = "doc-images";
const RAW_PREFIX = "/api/upload/raw?";

// A GIF would lose its animation and an SVG has no pixels to reduce.
const NOT_SHRINKABLE = new Set(["image/gif", "image/svg+xml"]);

export function rawUploadUrl(key: string): string {
  return `/api/upload/raw?key=${encodeURIComponent(key)}`;
}

export function editorThumbKey(key: string): string | null {
  const m = /^(uploads\/)?doc-images\/([^/]+)$/.exec(key);
  return m ? `${m[1] ?? ""}${UPLOAD_KEY_PREFIX}/thumbs/${m[2]}` : null;
}

/** The small copy of an editor image, for cards. It may not exist: images
 * uploaded before copies were made, or ones too narrow to need one. */
export function editorThumbSrc(src: string): string | null {
  const key = editorImageKey(src);
  const thumb = key ? editorThumbKey(key) : null;
  return thumb ? rawUploadUrl(thumb) : null;
}

/** The S3 key behind an editor image src, or null for any other src. */
export function editorImageKey(src: string): string | null {
  if (!src.startsWith(RAW_PREFIX)) return null;
  return new URLSearchParams(src.slice(RAW_PREFIX.length)).get("key");
}

/** A small copy of an image, at most the card width, or null when it can't be decoded or re-encoded. */
export async function imageThumb(file: Blob): Promise<File | null> {
  if (NOT_SHRINKABLE.has(file.type)) return null;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return null;
  try {
    return await thumbFromBitmap(bitmap, Math.min(bitmap.width, GALLERY_THUMB_WIDTH));
  } finally {
    bitmap.close();
  }
}

function thumbFromBitmap(bitmap: ImageBitmap, width: number): Promise<File | null> {
  const height = Math.max(1, Math.round((bitmap.height * width) / bitmap.width));
  return scaledGalleryCopy(bitmap, width, height, "thumb");
}

/** The file to store and an optional small copy. A long or over-cap image is
 * stored as a smaller copy; a file that can't be shrunk goes through unchanged
 * so the upload reports the size cap. */
async function prepareImage(file: File): Promise<{ upload: File; thumb: File | null }> {
  const unchanged = { upload: file, thumb: null };
  if (!file.type.startsWith("image/") || NOT_SHRINKABLE.has(file.type)) return unchanged;
  // Rejects on formats the browser can't decode, like HEIC outside Safari.
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return unchanged;
  try {
    const overCap = file.size > MAX_UPLOAD_BYTES;
    const displaySize = galleryDisplaySize(bitmap.width, bitmap.height);
    let upload = file;
    if (overCap || displaySize) {
      const { width, height } = displaySize ?? bitmap;
      const copy = await scaledGalleryCopy(bitmap, width, height, "display");
      if (copy && copy.size <= MAX_UPLOAD_BYTES && (overCap || copy.size < file.size)) {
        const stem = file.name.replace(/\.[^.]*$/, "");
        upload = new File([copy], `${stem}.${copy.name.split(".").pop()}`, { type: copy.type });
      }
    }
    const thumb =
      bitmap.width > GALLERY_THUMB_WIDTH ? await thumbFromBitmap(bitmap, GALLERY_THUMB_WIDTH) : null;
    return { upload, thumb };
  } finally {
    bitmap.close();
  }
}

/** Upload one media file (image, document attachment, or video) and return
 * the stable src to store in the document. Matches BlockNote's `uploadFile`
 * editor option — BlockNote passes the chosen file for image, file, and video
 * blocks through this same callback.
 *
 * No accept filter here: the presign endpoint enforces `isBlockedUpload`
 * (defense-in-depth) and the individual block UIs pass their own accept
 * strings. We upload to the doc-images prefix so all editor media lives
 * under one key namespace. `notify` hears when an image had to be shrunk. */
export async function uploadEditorImage(
  file: File,
  notify?: (message: string) => void,
): Promise<string> {
  const { upload, thumb } = await prepareImage(file);
  if (upload !== file && file.size > MAX_UPLOAD_BYTES) {
    notify?.(
      `Image shrunk from ${formatBytes(file.size)} to ${formatBytes(upload.size)} to fit the ${MAX_UPLOAD_LABEL} limit.`,
    );
  }
  const meta = await uploadFileToS3AtKey(upload, newUploadKey(UPLOAD_KEY_PREFIX, upload.name));
  // The small copy takes its name from the key the server issued, so it goes second.
  const thumbKey = thumb ? editorThumbKey(meta.s3Key) : null;
  // Cards fall back to the full image, so a failed copy can't fail the upload.
  if (thumb && thumbKey) await uploadFileToS3AtKey(thumb, thumbKey).catch(() => null);
  return rawUploadUrl(meta.s3Key);
}

export function uploadErrorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : "Upload failed";
}

/** BlockNote swallows upload errors: the upload panel shows a generic
 * "Upload failed" and paste/drop show nothing, so surface the real reason
 * (e.g. the size cap) ourselves. Rethrows so BlockNote still resets its UI. */
export function withUploadErrorToast(
  upload: (file: File) => Promise<string>,
  showError: (message: string) => void,
): (file: File) => Promise<string> {
  return async (file) => {
    try {
      return await upload(file);
    } catch (err) {
      showError(uploadErrorMessage(err));
      throw err;
    }
  };
}
