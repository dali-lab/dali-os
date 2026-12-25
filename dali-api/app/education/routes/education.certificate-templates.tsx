import { quoted } from "~/lib/confirm-copy";
import { Notice } from "~/components/ui/Notice";
import { ROW_CLASS, ROWS_CLASS } from "~/components/ui/Table";
import { Pill } from "~/components/ui/Pill";
import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData, useFetcher, Link } from "react-router";
import { useRef, useState } from "react";
import { requireAuth, forbidden } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import {
  listCertificateTemplates,
  createCertificateTemplate,
  setDefaultCertificateTemplate,
  clearDefaultCertificateTemplate,
  renameCertificateTemplate,
  archiveCertificateTemplate,
} from "~/education/lib/certificate-templates.server";
import { DriveReceivers } from "~/components/drive/DriveReceivers";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { uploadFileToS3 } from "~/lib/upload-client";
import { formatDateShort } from "~/lib/display";
import { NoCertificateTemplatesState } from "~/education/components/EducationEmptyStates";

// Route types aren't generated until the route is registered in routes.ts, so
// we use loose arg types here.

export const handle = {
  breadcrumbTrail: [{ label: "Certificate templates" }],
};

export const meta = () => [{ title: "Certificate templates · DALI OS" }];

export async function loader({ request }: { request: Request }) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/education");
  return {
    templates: await listCertificateTemplates(),
  };
}

export async function action({ request }: { request: Request }) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCore(auth.user.sub))) return forbidden(request);

  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "create-template") {
    const name = String(formData.get("name") ?? "").trim();
    const result = await createCertificateTemplate({
      name,
      s3Key: String(formData.get("s3Key") ?? ""),
      fileName: String(formData.get("fileName") ?? "background"),
      contentType: String(formData.get("contentType") ?? "image/png"),
      sizeBytes: Number(formData.get("sizeBytes") ?? 0),
      bgWidth: Number(formData.get("bgWidth") ?? 0),
      bgHeight: Number(formData.get("bgHeight") ?? 0),
      actorId: auth.user.sub,
      request,
    });
    if ("error" in result) {
      return Response.json({ error: result.error }, { status: result.status });
    }
    return redirect(`/education/certificate-templates/${result.id}`);
  }

  if (intent === "set-default") {
    const templateId = String(formData.get("templateId") ?? "");
    const result = await setDefaultCertificateTemplate(templateId, auth.user.sub, request);
    if ("error" in result) {
      return Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json({ ok: true });
  }

  if (intent === "clear-default") {
    await clearDefaultCertificateTemplate(auth.user.sub, request);
    return Response.json({ ok: true });
  }

  if (intent === "rename") {
    const id = String(formData.get("templateId") ?? "");
    const name = String(formData.get("name") ?? "").trim();
    const result = await renameCertificateTemplate({ id, name, actorId: auth.user.sub, request });
    if ("error" in result) {
      return Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json({ ok: true });
  }

  if (intent === "delete-template") {
    const id = String(formData.get("templateId") ?? "");
    const result = await archiveCertificateTemplate(id, auth.user.sub, request);
    if ("error" in result) {
      return Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Unknown intent" }, { status: 400 });
}

export default function CertificateTemplatesPage() {
  const { templates } = useLoaderData<typeof loader>();
  const dialog = useDialog();
  const mutateFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const createFetcher = useFetcher<{ ok?: boolean; error?: string }>();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const defaultName = file.name.replace(/\.[^.]+$/, "");
    const name = await dialog.prompt({
      title: "Template name",
      label: "Name",
      defaultValue: defaultName,
      confirmLabel: "Create",
      validate: (v) => (v.trim() ? null : "Name is required"),
    });
    if (name == null) {
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setUploading(true);
    setUploadError(null);
    try {
      const meta = await uploadFileToS3(file, "certificate-templates");
      const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
        img.onerror = reject;
        img.src = URL.createObjectURL(file);
      });
      createFetcher.submit(
        {
          intent: "create-template",
          name,
          s3Key: meta.s3Key,
          fileName: meta.fileName,
          contentType: meta.contentType,
          sizeBytes: String(meta.sizeBytes),
          bgWidth: String(dims.w),
          bgHeight: String(dims.h),
        },
        { method: "post" },
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleRename(templateId: string, currentName: string) {
    const name = await dialog.prompt({
      title: "Rename template",
      label: "Name",
      defaultValue: currentName,
      confirmLabel: "Rename",
      validate: (v) => (v.trim() ? null : "Name is required"),
    });
    if (name == null) return;
    mutateFetcher.submit(
      { intent: "rename", templateId, name },
      { method: "post" },
    );
  }

  async function handleDelete(templateId: string, name: string) {
    const ok = await dialog.confirm({
      title: `Delete ${quoted(name, "this template")}?`,
      description: "It can no longer be used for new certificates. Certificates already issued keep their design.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    mutateFetcher.submit({ intent: "delete-template", templateId }, { method: "post" });
  }

  return (
    <div className="flex flex-col gap-6 px-4 py-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between gap-4">
        <PageTitle hidden>Certificate templates</PageTitle>
        <div className="flex items-center gap-2">
          {uploading && (
            <span className="text-sm text-muted-foreground">Uploading…</span>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg"
            className="hidden"
            onChange={handleFileChange}
            aria-hidden
          />
          <Button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            New template
          </Button>
        </div>
      </div>

      {uploadError && (
        <Notice tone="danger">
          {uploadError}
        </Notice>
      )}

      {mutateFetcher.data?.error && (
        <Notice tone="danger">
          {mutateFetcher.data.error}
        </Notice>
      )}

      {templates.length === 0 ? (
        <NoCertificateTemplatesState uploading={uploading} onUpload={() => fileInputRef.current?.click()} />
      ) : (
        <ul className={ROWS_CLASS}>
          {templates.map((t) => (
            <li
              key={t.id}
              className={`flex items-center gap-4 ${ROW_CLASS}`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{t.name}</span>
                  {t.isDefault && (
                    <Pill>Default</Pill>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t.fieldCount} {t.fieldCount === 1 ? "field" : "fields"} · Created{" "}
                  {formatDateShort(t.createdAt)}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Link
                  to={`/education/certificate-templates/${t.id}`}
                  className={buttonClasses("secondary")}
                >
                  Edit
                </Link>

                {t.isDefault ? (
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() =>
                      mutateFetcher.submit(
                        { intent: "clear-default" },
                        { method: "post" },
                      )
                    }
                  >
                    Clear default
                  </button>
                ) : (
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={() =>
                      mutateFetcher.submit(
                        { intent: "set-default", templateId: t.id },
                        { method: "post" },
                      )
                    }
                  >
                    Set as default
                  </button>
                )}

                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => handleRename(t.id, t.name)}
                >
                  Rename
                </button>

                <button
                  type="button"
                  className="text-xs text-destructive hover:underline"
                  onClick={() => handleDelete(t.id, t.name)}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Where uploaded background images auto-file in Drive (Core-managed). */}
      <div className="rounded-lg border border-border bg-card p-4">
        <DriveReceivers processType="Core" only={["CertificateBackgrounds"]} />
      </div>
    </div>
  );
}
