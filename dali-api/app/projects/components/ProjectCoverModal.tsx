import { useEffect, useRef } from "react";
import { useFetcher } from "react-router";
import { CoverStudio } from "~/components/cover/CoverStudio";
import { uploadCoverImage } from "~/components/cover/upload-cover-image";

export function uploadProjectImage(projectId: string, file: File): Promise<string> {
  return uploadCoverImage(`project-images/${projectId}`, file);
}

export function ProjectCoverModal({
  projectId,
  initialCover,
  initialImageUrl,
  onClose,
}: {
  projectId: string;
  initialCover: string | null;
  initialImageUrl: string | null;
  onClose: () => void;
}) {
  const fetcher = useFetcher<{ error?: string }>();
  const previews = useRef(new Map<string, string>(initialCover && initialImageUrl ? [[initialCover, initialImageUrl]] : []));
  const saving = fetcher.state !== "idle";
  const error = fetcher.data && "error" in fetcher.data ? (fetcher.data.error ?? null) : null;
  const submitted = useRef(false);

  useEffect(() => {
    if (submitted.current && fetcher.state === "idle" && !error) onClose();
  }, [fetcher.state, error, onClose]);

  useEffect(() => {
    const map = previews.current;
    return () => map.forEach((u) => u.startsWith("blob:") && URL.revokeObjectURL(u));
  }, []);

  return (
    <CoverStudio
      busy={saving}
      heading="Project cover"
      submitLabel="Save cover"
      initialCover={initialCover}
      onClose={onClose}
      serverError={error}
      imageSrc={(value) => previews.current.get(value) ?? value}
      uploadImage={async (file) => {
        const key = await uploadProjectImage(projectId, file);
        previews.current.set(key, URL.createObjectURL(file));
        return key;
      }}
      onSubmit={(cover) => {
        submitted.current = true;
        fetcher.submit({ intent: "update-image", imageUrl: cover }, { method: "post" });
      }}
    />
  );
}
