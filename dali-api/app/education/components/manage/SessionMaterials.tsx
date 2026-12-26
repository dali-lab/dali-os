import { Button } from "~/components/ui/Button";
import { useRef, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";
import { Select } from "~/components/ui/floating";
import { Upload, X } from "lucide-react";
import { uploadFileToS3 } from "~/lib/upload-client";
import { IconButton } from "~/components/ui/IconButton";

export function SessionMaterials({
  offeringId,
  sessionId,
  materials,
}: {
  offeringId: string;
  sessionId: string;
  materials: {
    id: string;
    title: string;
    kind: "page" | "file";
    sessionId: string | null;
    href: string;
  }[];
}) {
  const fetcher = useFetcher();
  const revalidator = useRevalidator();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const meta = await uploadFileToS3(file, `offering/${offeringId}/materials`);
      const res = await fetch(`/api/education/${offeringId}/files`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: file.name, sessionId, ...meta }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "Failed to register file");
      }
      revalidator.revalidate();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }
  const attached = materials.filter((m) => m.sessionId === sessionId);
  const available = materials.filter((m) => m.sessionId !== sessionId);

  const setSession = (m: { id: string; kind: "page" | "file" }, to: string) =>
    fetcher.submit(
      {
        intent: m.kind === "page" ? "set-material-session" : "set-file-session",
        [m.kind === "page" ? "pageId" : "fileId"]: m.id,
        sessionId: to,
      },
      { method: "post" },
    );

  const uploadButton = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        onChange={upload}
        className="hidden"
        aria-hidden
        tabIndex={-1}
      />
      <Button
        pending={uploading}
        onClick={() => fileInputRef.current?.click()}
        variant="secondary"
      >
        <Upload className="size-icon-sm" aria-hidden />
        Upload
      </Button>
    </>
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-muted-foreground">Materials</span>
      {attached.map((m) => (
        <span
          key={m.id}
          className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1"
        >
          <a href={m.href} className="text-foreground hover:underline">
            {m.title}
          </a>
          <IconButton
            label={`Remove ${m.title} from this session`}
            icon={X}
            onClick={() => setSession(m, "")}
          />
        </span>
      ))}
      {attached.length === 0 && <span className="text-muted-foreground">None yet.</span>}
      {available.length > 0 && (
        <Select
          value=""
          onChange={(id) => {
            const m = available.find((x) => x.id === id);
            if (m) setSession(m, sessionId);
          }}
          placeholder="Add from this course"
          ariaLabel="Add material from this course"
          options={available.map((m) => ({
            value: m.id,
            label: m.sessionId ? `${m.title} (move here)` : m.title,
          }))}
        />
      )}
      {uploadButton}
      {uploadError && <span className="text-destructive">{uploadError}</span>}
    </div>
  );
}
