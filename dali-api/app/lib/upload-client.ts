import { fileMatchesAccept, uploadCapForKey } from "~/lib/file-validation";

export type UploadedFileMeta = {
  s3Key: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
};

// Client-side: presign → direct S3 POST. Returns the metadata callers persist
// (e.g. POST /api/projects/:id/files). Mirrors PhotoUploadField's flow but
// generic over file type. `keyPrefix` namespaces the object under uploads/.
// `presignUrl` swaps in a scoped presign endpoint that takes the same body,
// e.g. a form's own upload route, which works without a session.
export async function uploadFileToS3(
  file: File,
  keyPrefix: string,
  accept?: string,
  presignUrl = "/api/upload/presign",
): Promise<UploadedFileMeta> {
  return uploadFileToS3AtKey(file, newUploadKey(keyPrefix, file.name), accept, presignUrl);
}

export function newUploadKey(keyPrefix: string, fileName: string): string {
  const safeName = fileName.replace(/[^A-Za-z0-9._-]/g, "_");
  return `${keyPrefix.replace(/^\/+|\/+$/g, "")}/${crypto.randomUUID()}-${safeName}`;
}

export async function uploadFileToS3AtKey(
  file: File,
  key: string,
  accept?: string,
  presignUrl = "/api/upload/presign",
): Promise<UploadedFileMeta> {
  const contentType = file.type || "application/octet-stream";

  // The cap depends on where the file goes: 100 MB for project files and the
  // Drive, 50 MB for form uploads, 10 MB for everything else. Read off the built key, not the prefix —
  // callers pass prefixes with and without a trailing slash.
  const cap = uploadCapForKey(key);
  if (file.size > cap.maxBytes) {
    throw new Error(`File too large (max ${cap.label})`);
  }
  if (accept && !fileMatchesAccept(file.name, file.type, accept)) {
    throw new Error(`File type not allowed. Accepted: ${accept}`);
  }

  const presignRes = await fetch(presignUrl, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, contentType, contentLength: file.size, accept }),
  });
  if (!presignRes.ok) {
    const b = (await presignRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(b.error ?? "Failed to get upload URL");
  }
  const { url, fields, key: scopedKey } = (await presignRes.json()) as {
    url: string;
    fields: Record<string, string>;
    key: string;
  };

  const formData = new FormData();
  for (const [n, v] of Object.entries(fields)) formData.append(n, v);
  formData.append("file", file, file.name);
  const uploadRes = await fetch(url, { method: "POST", body: formData });
  if (!uploadRes.ok) {
    const text = await uploadRes.text().catch(() => "");
    // S3 names the error in the body; don't depend on which 4xx carries it.
    if (/EntityTooLarge/i.test(text)) {
      throw new Error(`File too large (max ${cap.label})`);
    }
    throw new Error("Upload to storage failed");
  }

  return { s3Key: scopedKey, fileName: file.name, contentType, sizeBytes: file.size };
}

// Human-readable byte size for version lists.
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(value >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}
