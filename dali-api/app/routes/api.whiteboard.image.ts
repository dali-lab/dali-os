import { requireAuth } from "~/lib/auth";
import { getObjectBytes } from "~/lib/s3.server";
import { WHITEBOARD_RASTER_TYPES } from "~/lib/upload-keys";

const WHITEBOARD_KEY_PREFIX = "uploads/whiteboard-images/";
const INLINE_IMAGE_TYPES = new Set(WHITEBOARD_RASTER_TYPES.split(","));
const SVG_TYPE = "image/svg+xml";
const LOCKED_DOWN = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
};

// GET /api/whiteboard/image?key=uploads/whiteboard-images/...
//
// Streams a whiteboard image's bytes from S3 SAME-ORIGIN. Unlike
// /api/upload/raw (which 302-redirects to a presigned S3 URL), this proxies the
// bytes through our origin on purpose: Excalidraw draws images onto its canvas,
// and a cross-origin image taints the canvas — which would break PNG/SVG export
// and, when the browser loads with crossOrigin, the image itself. Serving from
// our own origin keeps the canvas clean.
//
// Auth-gated like the other upload routes (any signed-in member with the URL —
// the same model as BlockNote doc images). Keys are uuid-named and immutable, so
// the browser may cache aggressively.
export async function loader({ request }: { request: Request }) {
  const auth = await requireAuth(request);
  if (!auth.ok) return Response.json({ error: "Unauthorized" }, { status: 401 });

  // Whiteboard images only. This route reads the whole object into memory, and
  // Drive / project files can be 100 MB — any other uploads/ key would let a
  // few requests exhaust the machine (#1783).
  const key = new URL(request.url).searchParams.get("key");
  if (!key || !key.startsWith(WHITEBOARD_KEY_PREFIX) || key.includes("..")) {
    return Response.json({ error: "key must be a whiteboard image key" }, { status: 400 });
  }

  let stored: Awaited<ReturnType<typeof getObjectBytes>>;
  try {
    stored = await getObjectBytes(key);
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const contentType = (stored.contentType ?? "").split(";")[0].trim().toLowerCase();
  const inline = INLINE_IMAGE_TYPES.has(contentType);
  if (!inline && contentType !== SVG_TYPE) {
    return new Response("Not an image", { status: 415, headers: LOCKED_DOWN });
  }
  // Wrap in a fresh Uint8Array<ArrayBuffer>: Node's Buffer<ArrayBufferLike>
  // isn't assignable to the DOM BodyInit type.
  return new Response(new Uint8Array(stored.body), {
    headers: {
      ...LOCKED_DOWN,
      "Content-Type": contentType,
      // An SVG can carry script, so it only ever loads as an image, never as a page.
      "Content-Disposition": inline ? "inline" : 'attachment; filename="image.svg"',
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
