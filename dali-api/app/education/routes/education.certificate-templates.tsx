import { quoted } from "~/lib/confirm-copy";
import { Notice } from "~/components/ui/Notice";
import { Pill } from "~/components/ui/Pill";
import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData, useFetcher } from "react-router";
import { useId, useRef, useState } from "react";
import { Check, Eye, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { requireAuth, forbidden } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import {
  listCertificateTemplateCards,
  createCertificateTemplate,
  setDefaultCertificateTemplate,
  clearDefaultCertificateTemplate,
  renameCertificateTemplate,
  archiveCertificateTemplate,
} from "~/education/lib/certificate-templates.server";
import { DriveReceivers } from "~/components/drive/DriveReceivers";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { uploadFileToS3 } from "~/lib/upload-client";
import { LISTS } from "~/lib/page-trails";
import { FilterBar, filterCountText } from "~/components/FilterBar";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { CoverCard } from "~/components/ui/CoverCard";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { IconButton } from "~/components/ui/IconButton";
import { Menu } from "~/components/ui/floating";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { CertificateTemplateView } from "~/education/components/CertificateTemplateView";
import { CERTIFICATE_FIELD_SAMPLE } from "~/education/lib/certificate-fields";
import { templateFieldSizes } from "~/education/lib/certificate-pdf.server";
import { NoCertificateTemplatesState } from "~/education/components/EducationEmptyStates";

export const handle = {
  breadcrumbTrail: [LISTS.offerings, { label: "Certificate templates" }],
};

export const meta = () => [{ title: "Certificate templates · DALI OS" }];

export async function loader({ request }: { request: Request }) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/education");
  const templates = await listCertificateTemplateCards();
  return {
    templates: templates.map((t) => ({ ...t, sizes: templateFieldSizes(t.fields, CERTIFICATE_FIELD_SAMPLE, t.bgWidth) })),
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
  const previewTitleId = useId();
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 250 });
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = templates.find((t) => t.id === previewId) ?? null;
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

  const error = uploadError ?? createFetcher.data?.error ?? mutateFetcher.data?.error;
  const words = query.trim().toLowerCase();
  const shown = templates.filter((t) => t.name.toLowerCase().includes(words));
  const working = uploading || createFetcher.state !== "idle";
  const pickBackground = () => fileInputRef.current?.click();

  return (
    <div className="flex flex-col gap-6">
      <PageTitle hidden>Certificate templates</PageTitle>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        onChange={handleFileChange}
        aria-hidden
      />
      {templates.length > 0 && (
        <FilterBar
          search={{ value: query, onChange: setQuery, placeholder: "Search templates" }}
          columns={[]}
          count={filterCountText(shown.length, templates.length, ["template", "templates"])}
          end={
            <Button pending={working} onClick={pickBackground}>
              <Plus className="size-icon" aria-hidden />
              New template
            </Button>
          }
        />
      )}
      {error && <Notice tone="danger">{error}</Notice>}

      {templates.length === 0 ? (
        <NoCertificateTemplatesState uploading={working} onUpload={pickBackground} />
      ) : shown.length === 0 ? (
        <NoResults title="No templates match" onClear={() => setQuery("")} />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-6">
          {shown.map((t) => (
            <CoverCard
              key={t.id}
              to={`/education/certificate-templates/${t.id}`}
              title={
                <>
                  {t.name}
                  {t.isDefault && <Pill className="ml-2 align-middle">Default</Pill>}
                </>
              }
              facts={t.usedBy === 0 ? "Not used yet" : `Used by ${t.usedBy} ${t.usedBy === 1 ? "course" : "courses"}`}
              cover={
                <div className="absolute inset-0 flex items-center justify-center p-4">
                  <Picture template={t} className="border border-border" />
                </div>
              }
              menu={
                <Menu
                  align="right"
                  ariaLabel={`Actions for ${t.name}`}
                  trigger={<IconButton label={`Actions for ${t.name}`} icon={MoreHorizontal} size="md" />}
                >
                  <Menu.Item icon={<Eye className="size-icon-sm" />} onSelect={() => setPreviewId(t.id)}>
                    Preview
                  </Menu.Item>
                  <Menu.Separator />
                  <Menu.Item icon={<Pencil className="size-icon-sm" />} onSelect={() => void handleRename(t.id, t.name)}>
                    Rename
                  </Menu.Item>
                  <Menu.Item
                    icon={<Check className="size-icon-sm" />}
                    onSelect={() =>
                      mutateFetcher.submit(t.isDefault ? { intent: "clear-default" } : { intent: "set-default", templateId: t.id }, {
                        method: "post",
                      })
                    }
                  >
                    {t.isDefault ? "Stop using as default" : "Set as default"}
                  </Menu.Item>
                  <Menu.Separator />
                  <Menu.Item destructive icon={<Trash2 className="size-icon-sm" />} onSelect={() => void handleDelete(t.id, t.name)}>
                    Delete template
                  </Menu.Item>
                </Menu>
              }
            />
          ))}
        </div>
      )}

      <DriveReceivers processType="Core" only={["CertificateBackgrounds"]} rowTitle="Backgrounds are saved in Drive" />

      <Modal open={preview !== null} onClose={() => setPreviewId(null)} labelledBy={previewTitleId} containerClassName={modalCardClass("large")}>
        <ModalHeader
          titleId={previewTitleId}
          title={preview?.name ?? ""}
          subtitle="With sample names and dates."
          onClose={() => setPreviewId(null)}
        />
        {preview && <Picture template={preview} className="border border-border" full />}
      </Modal>
    </div>
  );
}

type Card = Awaited<ReturnType<typeof listCertificateTemplateCards>>[number] & { sizes: number[] };

function Picture({ template, className, full = false }: { template: Card; className?: string; full?: boolean }) {
  const { bgUrl, bgWidth, bgHeight, fields, sizes, name } = template;
  if (!bgUrl) return <p className="text-sm text-muted-foreground">No picture. Restore or replace its background in Drive.</p>;
  return (
    <div className={full ? "w-full" : "h-full max-w-full"} style={{ aspectRatio: `${bgWidth} / ${bgHeight}` }}>
      <CertificateTemplateView template={{ bgUrl, bgWidth, bgHeight, fields }} values={CERTIFICATE_FIELD_SAMPLE} sizes={sizes} alt={`${name} with sample text`} className={className} />
    </div>
  );
}
