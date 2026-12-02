import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { slugify } from "~/booking/lib/slug";

export async function uniqueAgreementSlug(name: string): Promise<string> {
  const base = slugify(name) || "agreement";
  let slug = base;
  for (let n = 2; await prisma.signingDocument.findUnique({ where: { slug }, select: { id: true } }); n++) {
    slug = `${base}-${n}`;
  }
  return slug;
}

export async function renameAgreement(opts: {
  documentId: string;
  name: string;
  userId: string;
  request?: Request;
}): Promise<{ ok: true } | { error: string }> {
  const name = opts.name.trim();
  if (!name) return { error: "Name is required" };
  await prisma.signingDocument.update({ where: { id: opts.documentId }, data: { name } });
  await logAuditEvent({
    action: "signing.rename",
    userId: opts.userId,
    targetId: opts.documentId,
    metadata: { name },
    request: opts.request,
  });
  return { ok: true };
}
