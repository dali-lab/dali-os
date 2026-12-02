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

function thumbKeyFor(key: string): string | null {
  const m = /^(uploads\/)?doc-images\/([^/]+)$/.exec(key);
  return m ? `${m[1] ?? ""}${UPLOAD_KEY_PREFIX}/thumbs/${m[2]}` : null;
}

/** The small copy of an editor image, for cards. It may not exist: images
 * uploaded before copies were made, or ones too narrow to need one. */
export function editorThumbSrc(src: string): string | null {
  if (!src.startsWith(RAW_PREFIX)) return null;
  const key = new URLSearchParams(src.slice(RAW_PREFIX.length)).get("key");
  const thumb = key ? thumbKeyFor(key) : null;
  return thumb ? rawUploadUrl(thumb) : null;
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
      bitmap.width > GALLERY_THUMB_WIDTH
        ? await scaledGalleryCopy(
            bitmap,
            GALLERY_THUMB_WIDTH,
            Math.max(1, Math.round((bitmap.height * GALLERY_THUMB_WIDTH) / bitmap.width)),
            "thumb",
          )
        : null;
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
  const key = newUploadKey(UPLOAD_KEY_PREFIX, upload.name);
  const thumbKey = thumbKeyFor(key);
  const [meta] = await Promise.all([
    uploadFileToS3AtKey(upload, key),
    // Cards fall back to the full image, so a failed copy can't fail the upload.
    thumb && thumbKey ? uploadFileToS3AtKey(thumb, thumbKey).catch(() => null) : null,
  ]);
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
