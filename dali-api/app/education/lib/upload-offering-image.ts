import { MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, fileMatchesAccept } from "~/lib/file-validation";

export const OFFERING_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

export async function uploadOfferingImage(keyPrefix: string, file: File): Promise<string> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`Image too large (max ${MAX_UPLOAD_LABEL})`);
  if (!fileMatchesAccept(file.name, file.type, OFFERING_IMAGE_ACCEPT)) throw new Error("Please choose an image.");
  const ext = file.type === "image/png" ? "png" : file.type === "image/gif" ? "gif" : file.type === "image/webp" ? "webp" : "jpg";
  const presign = await fetch("/api/upload/presign", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      key: `${keyPrefix}/${crypto.randomUUID()}.${ext}`,
      contentType: file.type,
      contentLength: file.size,
      accept: OFFERING_IMAGE_ACCEPT,
    }),
  });
  if (!presign.ok) throw new Error("Failed to get upload URL");
  const { url, fields, key } = await presign.json();
  const form = new FormData();
  for (const [n, v] of Object.entries(fields as Record<string, string>)) form.append(n, v);
  form.append("file", file, file.name);
  const res = await fetch(url, { method: "POST", body: form });
  if (!res.ok) throw new Error("Upload failed");
  return key as string;
}
