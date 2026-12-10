import { requireAuth } from "~/lib/auth";
import { isLabMemberOrAlum } from "~/lib/roles";
import { checkRateLimit } from "~/lib/rate-limit";
import { isS3Configured } from "~/lib/s3.server";
import { importSlidesFromLink, SlideImportError } from "~/components/slides/google-slides.server";

export async function action({ request }: { request: Request }) {
  const auth = await requireAuth(request);
  if (!auth.ok) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await isLabMemberOrAlum(auth.user.sub, request))) return Response.json({ error: "Forbidden" }, { status: 403 });
  const limited = checkRateLimit(request, { max: 6, windowMs: 60_000 }, auth.user.sub);
  if (limited) return limited;

  const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
  const url = typeof body?.url === "string" ? body.url.trim() : "";
  if (!url || url.length > 2000) return Response.json({ error: "Paste a link to a Google Slides deck or an image." }, { status: 400 });
  if (!isS3Configured()) return Response.json({ error: "File storage isn't set up here, so slides can't be copied." }, { status: 503 });

  try {
    return Response.json(await importSlidesFromLink(url));
  } catch (err) {
    if (err instanceof SlideImportError) return Response.json({ error: err.message }, { status: 400 });
    console.error("slide link import failed:", err);
    return Response.json({ error: "Something went wrong copying those slides. Try again." }, { status: 500 });
  }
}
