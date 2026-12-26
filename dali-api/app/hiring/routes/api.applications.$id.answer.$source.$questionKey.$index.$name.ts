import { Readable } from "node:stream";
import type { Route } from "./+types/api.applications.$id.answer.$source.$questionKey.$index.$name";
import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { hasCycleAccess } from "~/lib/roles";
import { requireApiSignedOrForbidden } from "~/hiring/lib/confidentiality";
import { attachmentDisposition, getObjectStream } from "~/lib/s3.server";
import { openBlindAnswer } from "~/hiring/lib/blind-answer-link.server";

const INLINE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

// Blind review opens an applicant's uploads and links through here, so neither the page nor the
// address bar of a file carries its name. A link has to send the reviewer on to the real address.
export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  const current = await prisma.application.findUnique({
    where: { id: params.id },
    select: { id: true, userId: true, applicationCycleId: true },
  });
  if (!current || !(await hasCycleAccess(auth.user.sub, current.applicationCycleId))) {
    return new Response("Not found", { status: 404 });
  }
  const gate = await requireApiSignedOrForbidden(auth.user.sub, current.applicationCycleId);
  if (gate) return gate;

  const target = await openBlindAnswer({
    viewerId: auth.user.sub,
    current,
    priorId: new URL(request.url).searchParams.get("prior"),
    source: params.source,
    questionKey: params.questionKey,
    index: Number(params.index),
    request,
  });
  if (!target) return new Response("Not found", { status: 404 });

  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (target.kind === "link") return new Response(null, { status: 302, headers: { ...headers, Location: target.url } });

  const body = await getObjectStream(target.key);
  if (!body) return new Response("Not found", { status: 404, headers });
  const type = INLINE_TYPES[target.name.split(".").pop() ?? ""];
  return new Response(Readable.toWeb(Readable.from(body)) as unknown as ReadableStream, {
    headers: {
      ...headers,
      "Content-Type": type ?? "application/octet-stream",
      "Content-Disposition": type ? `inline; filename="${target.name}"` : attachmentDisposition(target.name),
      "X-Content-Type-Options": "nosniff",
    },
  });
}
