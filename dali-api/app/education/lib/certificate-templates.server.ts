// Certificate template CRUD, binding, and render resolution. Templates are a
// background image + placed dynamic fields (see certificate-fields.ts). A
// template is bound to an offering (EducationCertificateBinding) or serves as
// the single lab-wide default (isDefault); issuance stamps the resolved id onto
// the EducationCertificate.

import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { emitOfferingUpdated } from "~/lib/offering-events.server";
import { getObjectBytes, getDownloadUrl } from "~/lib/s3.server";
import { createFileWithVersion } from "~/drive/lib/file-lifecycle.server";
import { resolveFilingFolder, singletonSlot } from "~/drive/lib/drive-receivers.server";
import { isUploadKeyIssuedTo } from "~/lib/upload-keys";
import { backgroundIssue, parsePlacedFields, type BackgroundIssue, type PlacedField } from "./certificate-fields";

async function backgroundVersion(
  fileId: string,
): Promise<{ s3Key: string; contentType: string; issue: BackgroundIssue | null } | null> {
  const f = await prisma.projectFile.findFirst({
    where: { id: fileId, archivedAt: null },
    select: { currentVersion: { select: { s3Key: true, contentType: true } } },
  });
  if (!f?.currentVersion) return null;
  const { s3Key, contentType } = f.currentVersion;
  return { s3Key, contentType: contentType ?? "image/png", issue: backgroundIssue(contentType, s3Key) };
}

export async function getCertificateTemplateBackground(
  fileId: string,
): Promise<{ bgUrl: string; bgIssue: null } | { bgUrl: null; bgIssue: BackgroundIssue } | null> {
  const v = await backgroundVersion(fileId);
  if (!v) return null;
  if (v.issue) return { bgUrl: null, bgIssue: v.issue };
  return { bgUrl: await getDownloadUrl(v.s3Key, { contentType: v.contentType, inline: true }), bgIssue: null };
}

export type CertificateTemplateSummary = {
  id: string;
  name: string;
  isDefault: boolean;
  fieldCount: number;
  createdAt: Date;
};

/** Library list for the Core management page (newest first, non-archived). */
export async function listCertificateTemplates(): Promise<CertificateTemplateSummary[]> {
  const rows = await prisma.certificateTemplate.findMany({
    where: { archivedAt: null },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    select: { id: true, name: true, isDefault: true, fields: true, createdAt: true },
  });
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    isDefault: t.isDefault,
    fieldCount: parsePlacedFields(t.fields).length,
    createdAt: t.createdAt,
  }));
}

/** The templates page: each one with its picture and how many courses use it. The lab default also counts courses that picked none. */
export async function listCertificateTemplateCards() {
  const rows = await prisma.certificateTemplate.findMany({
    where: { archivedAt: null },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    select: { id: true, name: true, isDefault: true, fields: true, bgWidth: true, bgHeight: true, backgroundFileId: true },
  });
  const offerings = await prisma.educationOffering.findMany({
    where: { type: { not: "Workshop" } },
    select: { id: true },
  });
  const bindings = await prisma.educationCertificateBinding.findMany({
    where: { templateId: { in: rows.map((t) => t.id) } },
    select: { offeringId: true, templateId: true },
  });
  const bound = new Map(bindings.map((b) => [b.offeringId, b.templateId]));
  const defaultId = rows.find((t) => t.isDefault)?.id;
  const uses = new Map<string, number>();
  for (const { id } of offerings) {
    const templateId = bound.get(id) ?? defaultId;
    if (templateId) uses.set(templateId, (uses.get(templateId) ?? 0) + 1);
  }
  return Promise.all(
    rows.map(async ({ backgroundFileId, fields, ...t }) => ({
      ...t,
      fields: parsePlacedFields(fields),
      bgUrl: (await getCertificateTemplateBackground(backgroundFileId))?.bgUrl ?? null,
      usedBy: uses.get(t.id) ?? 0,
    })),
  );
}

/** Full template for the editor (fields + background metadata). */
export async function getCertificateTemplate(id: string) {
  const t = await prisma.certificateTemplate.findFirst({
    where: { id, archivedAt: null },
    select: {
      id: true,
      name: true,
      backgroundFileId: true,
      bgWidth: true,
      bgHeight: true,
      fields: true,
      isDefault: true,
    },
  });
  if (!t) return null;
  return { ...t, fields: parsePlacedFields(t.fields) };
}

export async function createCertificateTemplate(args: {
  name: string;
  // The uploaded background image (already in S3 via the presign flow). Recorded
  // as a Drive ProjectFile so it's browsable + auto-filed into the bound folder.
  s3Key: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  bgWidth: number;
  bgHeight: number;
  actorId: string;
  request?: Request;
}, tx?: EventTx): Promise<{ id: string } | { error: string; status: number }> {
  const name = args.name.trim();
  if (!name) return { error: "Name is required", status: 400 };
  if (!isUploadKeyIssuedTo(args.s3Key, args.actorId, "certificate-templates"))
    return { error: "Invalid background image", status: 400 };
  if (backgroundIssue(args.contentType, args.s3Key))
    return { error: "The background must be a PNG or JPG image", status: 400 };
  if (!(args.bgWidth > 0 && args.bgHeight > 0))
    return { error: "Background dimensions are required", status: 400 };

  // Auto-file the background into the CertificateTemplates folder binding
  // (creates a default Core-scoped folder on first upload; Core can repoint it).
  const { folderId: folderPageId } = await resolveFilingFolder(
    singletonSlot("Core", "CertificateBackgrounds"),
    args.actorId,
  );

  return withEventsTx(tx, async (db) => {
    const { id: fileId } = await createFileWithVersion(
      {
        actorId: args.actorId,
        file: { workspaceType: "Core", workspaceId: null, folderPageId, title: args.fileName || name },
        version: {
          s3Key: args.s3Key,
          fileName: args.fileName,
          contentType: args.contentType,
          sizeBytes: args.sizeBytes,
        },
      },
      db,
    );
    const created = await db.certificateTemplate.create({
      data: {
        name,
        backgroundFileId: fileId,
        bgWidth: Math.round(args.bgWidth),
        bgHeight: Math.round(args.bgHeight),
        createdById: args.actorId,
        fields: [],
      },
      select: { id: true },
    });
    await emit(db, {
      type: "education.certificate_template.updated",
      entityId: created.id,
      actor: memberActor(args.actorId),
      data: { change: "created" },
      request: args.request,
    });
    return created;
  });
}

async function assertTemplate(id: string) {
  const t = await prisma.certificateTemplate.findFirst({
    where: { id, archivedAt: null },
    select: { id: true },
  });
  return t;
}

/** Persist the placed-field layout from the editor. */
export async function saveCertificateTemplateFields(args: {
  id: string;
  fields: PlacedField[];
}): Promise<{ ok: true } | { error: string; status: number }> {
  if (!(await assertTemplate(args.id))) return { error: "Template not found", status: 404 };
  // Round-trip through the parser so only valid rows land in the DB.
  await prisma.certificateTemplate.update({
    where: { id: args.id },
    data: { fields: parsePlacedFields(args.fields) },
  });
  return { ok: true };
}

export async function renameCertificateTemplate(args: {
  id: string;
  name: string;
  actorId: string;
  request?: Request;
}, tx?: EventTx): Promise<{ ok: true } | { error: string; status: number }> {
  const name = args.name.trim();
  if (!name) return { error: "Name is required", status: 400 };
  if (!(await assertTemplate(args.id))) return { error: "Template not found", status: 404 };
  await withEventsTx(tx, async (db) => {
    await db.certificateTemplate.update({ where: { id: args.id }, data: { name } });
    await emit(db, {
      type: "education.certificate_template.updated",
      entityId: args.id,
      actor: memberActor(args.actorId),
      data: { change: "renamed" },
      request: args.request,
    });
  });
  return { ok: true };
}

export async function archiveCertificateTemplate(
  id: string,
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<{ ok: true } | { error: string; status: number }> {
  const t = await prisma.certificateTemplate.findFirst({
    where: { id, archivedAt: null },
    select: { backgroundFileId: true },
  });
  if (!t) return { error: "Template not found", status: 404 };
  // Drop any per-offering bindings that point here (resolution falls back to the
  // default / built-in design) and archive the background file out of Drive too.
  await withEventsTx(tx, async (db) => {
    await db.educationCertificateBinding.deleteMany({ where: { templateId: id } });
    await db.projectFile.update({
      where: { id: t.backgroundFileId },
      data: { archivedAt: new Date() },
    });
    await db.certificateTemplate.update({
      where: { id },
      data: { archivedAt: new Date(), isDefault: false },
    });
    await emit(db, {
      type: "education.certificate_template.updated",
      entityId: id,
      actor: memberActor(actorId),
      data: { change: "archived" },
      request,
    });
  });
  return { ok: true };
}

/** Make one template the lab-wide default (clearing any prior default). */
export async function setDefaultCertificateTemplate(
  id: string,
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<{ ok: true } | { error: string; status: number }> {
  if (!(await assertTemplate(id))) return { error: "Template not found", status: 404 };
  await withEventsTx(tx, async (db) => {
    await db.certificateTemplate.updateMany({
      where: { isDefault: true, id: { not: id } },
      data: { isDefault: false },
    });
    await db.certificateTemplate.update({ where: { id }, data: { isDefault: true } });
    await emit(db, {
      type: "education.certificate_template.updated",
      entityId: id,
      actor: memberActor(actorId),
      data: { change: "default_set" },
      request,
    });
  });
  return { ok: true };
}

/** Clear the lab-wide default entirely (fall back to the built-in design). */
export async function clearDefaultCertificateTemplate(
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<{ ok: true }> {
  await withEventsTx(tx, async (db) => {
    const cleared = await db.certificateTemplate.updateManyAndReturn({
      where: { isDefault: true },
      data: { isDefault: false },
      select: { id: true },
    });
    for (const row of cleared) {
      await emit(db, {
        type: "education.certificate_template.updated",
        entityId: row.id,
        actor: memberActor(actorId),
        data: { change: "default_cleared" },
        request,
      });
    }
  });
  return { ok: true };
}

/** Bind (or clear, when templateId is null) an offering's certificate template. */
export async function bindOfferingCertificateTemplate(args: {
  offeringId: string;
  templateId: string | null;
  actorId: string;
  request?: Request;
}, tx?: EventTx): Promise<{ ok: true } | { error: string; status: number }> {
  const { templateId } = args;
  if (templateId !== null && !(await assertTemplate(templateId)))
    return { error: "Template not found", status: 404 };
  await withEventsTx(tx, async (db) => {
    if (templateId === null) {
      await db.educationCertificateBinding.deleteMany({ where: { offeringId: args.offeringId } });
    } else {
      await db.educationCertificateBinding.upsert({
        where: { offeringId: args.offeringId },
        create: { offeringId: args.offeringId, templateId },
        update: { templateId },
      });
    }
    await emitOfferingUpdated(db, {
      offeringId: args.offeringId,
      fields: ["certificateTemplate"],
      actorId: args.actorId,
      request: args.request,
    });
  });
  return { ok: true };
}

/** The template currently bound to an offering (override or null → default). */
export async function getOfferingCertificateBinding(offeringId: string) {
  const b = await prisma.educationCertificateBinding.findUnique({
    where: { offeringId },
    select: { templateId: true },
  });
  return b?.templateId ?? null;
}

/**
 * Which template applies to an offering, resolved at issue time:
 * per-offering binding → lab-wide default → null (built-in design). Archived
 * templates are skipped so a deleted design never sticks to new certificates.
 */
export async function resolveCertificateTemplateId(offeringId: string): Promise<string | null> {
  const binding = await prisma.educationCertificateBinding.findUnique({
    where: { offeringId },
    select: { templateId: true },
  });
  if (binding) {
    const bound = await prisma.certificateTemplate.findFirst({
      where: { id: binding.templateId, archivedAt: null },
      select: { id: true },
    });
    if (bound) return bound.id;
  }
  const def = await prisma.certificateTemplate.findFirst({
    where: { isDefault: true, archivedAt: null },
    select: { id: true },
  });
  return def?.id ?? null;
}

export type CertificateRenderTemplate = {
  bgWidth: number;
  bgHeight: number;
  fields: PlacedField[];
  background: Buffer;
  contentType: string;
};

/**
 * Everything the renderer needs for a template-backed certificate: the
 * background image bytes + placed fields. Returns null when the template is
 * gone/archived or its background can't be fetched — callers fall back to the
 * built-in design.
 */
export async function getCertificateRenderTemplate(
  templateId: string,
): Promise<CertificateRenderTemplate | null> {
  const t = await prisma.certificateTemplate.findFirst({
    where: { id: templateId, archivedAt: null },
    select: { backgroundFileId: true, bgWidth: true, bgHeight: true, fields: true },
  });
  if (!t) return null;
  const version = await backgroundVersion(t.backgroundFileId);
  if (!version || version.issue) return null;
  try {
    const { body, contentType } = await getObjectBytes(version.s3Key);
    return {
      bgWidth: t.bgWidth,
      bgHeight: t.bgHeight,
      fields: parsePlacedFields(t.fields),
      background: body,
      contentType: contentType ?? version.contentType,
    };
  } catch {
    return null;
  }
}

export type CertificateWebTemplate = {
  bgUrl: string;
  bgWidth: number;
  bgHeight: number;
  fields: PlacedField[];
};

/**
 * The on-screen (HTML) render data for a template-backed certificate: a
 * presigned background URL + placed fields + dimensions. The certificate page
 * overlays the resolved field values on the image with CSS. Null when the
 * template is gone/archived → the page falls back to the built-in HTML design.
 */
export async function getCertificateWebTemplate(
  templateId: string,
): Promise<CertificateWebTemplate | null> {
  const t = await prisma.certificateTemplate.findFirst({
    where: { id: templateId, archivedAt: null },
    select: { backgroundFileId: true, bgWidth: true, bgHeight: true, fields: true },
  });
  if (!t) return null;
  const version = await backgroundVersion(t.backgroundFileId);
  if (!version || version.issue) return null;
  const bgUrl = await getDownloadUrl(version.s3Key, {
    contentType: version.contentType,
    inline: true,
  });
  return {
    bgUrl,
    bgWidth: t.bgWidth,
    bgHeight: t.bgHeight,
    fields: parsePlacedFields(t.fields),
  };
}
