// Image URLs in public API responses.
//
// Uploaded images live in a private S3 bucket, and the presigned URLs
// resolvePhotoUrl hands out expire in an hour — fine for a logged-in page
// load, useless in a response the website caches and a browser holds onto.
// So public responses carry a stable, opaque path instead
// (`/api/media?key=uploads/...`) which the website's own Express server
// proxies, attaching its API key server-side. The browser never sees a
// dali-api URL or a credential.
//
// Values that are already absolute URLs (legacy pasted links) pass through
// untouched — there is nothing to proxy.

import { hasUnsafeKeyChars } from "~/lib/upload-keys";

const MEDIA_PATH = "/api/media";

export function publicMediaUrl(value: string | null | undefined): string | null {
  if (!value || value.startsWith("pattern:")) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `${MEDIA_PATH}?key=${encodeURIComponent(value)}`;
}

// What public responses link to: member photos, project covers and showcase
// media, and images in published story bodies.
const PUBLIC_MEDIA_PREFIXES = ["uploads/avatars/", "uploads/project-images/", "uploads/showcase/", "uploads/doc-images/"];

export function isServableMediaKey(key: string): boolean {
  if (hasUnsafeKeyChars(key) || key.split("/").some((s) => s === "" || s === "." || s === "..")) return false;
  return PUBLIC_MEDIA_PREFIXES.some((p) => key.startsWith(p));
}

// Document bodies store uploads as the session-authed `/api/upload/raw?key=…`
// redirect, which a public visitor can't follow. Point them at the proxied
// media path instead. Works on a single URL or on rendered HTML.
export function publicizeUploadUrls(value: string): string {
  return value.replaceAll("/api/upload/raw?key=", `${MEDIA_PATH}?key=`);
}
