// GET /api/upload/raw?key=uploads/doc-images/...
// 302-redirects to a presigned S3 read URL. Sibling of /api/upload/url
// (which returns JSON): this shape is directly usable as an <img src> or link
// href inside long-lived content (page-body images), where embedding a bare
// presigned URL would break once it expires.

import { requireAuth } from "~/lib/auth";
import { getDownloadUrl } from "~/lib/s3.server";
import { isReservedUploadKey } from "~/lib/file-validation";
import { canReadSubmissionFile } from "~/education/lib/submission-files.server";
import { submissionAssignmentIdForKey } from "~/lib/upload-keys";

// Every upload lands under a fresh uuid key, so its bytes never change.
const URL_WINDOW_S = 3600;

export async function loader({ request }: { request: Request }) {
  const auth = await requireAuth(request);
  if (!auth.ok) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const key = new URL(request.url).searchParams.get("key");
  if (!key || !key.startsWith("uploads/")) {
    return Response.json({ error: "key must be an uploads/ object key" }, { status: 400 });
  }

  if (isReservedUploadKey(key)) return Response.json({ error: "Not found" }, { status: 404 });
  if (submissionAssignmentIdForKey(key) !== null && !(await canReadSubmissionFile(auth.user.sub, key))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const url = await getDownloadUrl(key, { cacheFor: URL_WINDOW_S });
  return new Response(null, {
    status: 302,
    headers: { Location: url, "Cache-Control": `private, max-age=${URL_WINDOW_S}` },
  });
}
