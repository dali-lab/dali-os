import { resolveKeySegments } from "~/lib/file-validation";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const LEADING_UUID = new RegExp(`^${UUID}-?`, "i");
const UUID_DASH = new RegExp(`^${UUID}-`, "i");
const TAGGED_NAME = new RegExp(`^${UUID}-u_([A-Za-z0-9-]+)[_.]`);
const ID = "[A-Za-z0-9_-]+";

const RASTER_IMAGES = "image/png,image/jpeg,image/webp,image/gif";
/** Every pixel format Excalidraw takes. None of them can carry script. */
export const WHITEBOARD_RASTER_TYPES = `${RASTER_IMAGES},image/avif,image/bmp,image/x-icon`;

export type UploadAudience = "signedIn" | "labMember" | "enrolledStudent";

/** "none": the registrar expects a fixed name shape, so the key carries only the server's uuid. */
export type UploadPurpose = {
  audience: UploadAudience;
  owner: "tag" | "dir" | "derived" | "none";
  ownerId?: string;
  assignmentId?: string;
  baseDir?: string;
  accept?: string;
};

type Rule = {
  pattern: RegExp;
  audience: UploadAudience;
  owner: UploadPurpose["owner"];
  accept?: string;
  baseDir?: (m: RegExpExecArray) => string;
};

const RULES: Rule[] = [
  { pattern: /^(drive-files|lab-files)$/, audience: "signedIn", owner: "tag" },
  { pattern: new RegExp(`^project-files/${ID}$`), audience: "labMember", owner: "tag" },
  { pattern: /^doc-images$/, audience: "signedIn", owner: "tag" },
  {
    pattern: /^doc-images\/thumbs$/,
    audience: "signedIn",
    owner: "derived",
    accept: RASTER_IMAGES,
    baseDir: () => "doc-images",
  },
  {
    pattern: /^whiteboard-images$/,
    audience: "signedIn",
    owner: "tag",
    accept: `${WHITEBOARD_RASTER_TYPES},image/svg+xml`,
  },
  { pattern: new RegExp(`^avatars/(${ID})$`), audience: "signedIn", owner: "dir", accept: RASTER_IMAGES },
  { pattern: new RegExp(`^logos/${ID}$`), audience: "signedIn", owner: "tag", accept: RASTER_IMAGES },
  { pattern: /^feedback$/, audience: "signedIn", owner: "none", accept: "image/png" },
  { pattern: /^custom-emoji$/, audience: "signedIn", owner: "none", accept: "image/png,image/gif" },
  { pattern: new RegExp(`^project-images/${ID}$`), audience: "signedIn", owner: "tag", accept: RASTER_IMAGES },
  {
    pattern: new RegExp(`^project-images/${ID}/media$`),
    audience: "signedIn",
    owner: "tag",
    accept: `${RASTER_IMAGES},video/mp4,video/quicktime,video/webm`,
  },
  {
    pattern: new RegExp(`^project-images/(${ID})/thumbs$`),
    audience: "signedIn",
    owner: "derived",
    accept: RASTER_IMAGES,
    baseDir: (m) => `project-images/${m[1]}`,
  },
  { pattern: new RegExp(`^education/submissions/(${ID})$`), audience: "enrolledStudent", owner: "tag" },
  { pattern: new RegExp(`^offering/${ID}/materials$`), audience: "signedIn", owner: "tag" },
  { pattern: /^(offering-covers|offering-photos)$/, audience: "signedIn", owner: "tag", accept: RASTER_IMAGES },
  { pattern: /^(certificate-templates|email-attachments|listserv)$/, audience: "signedIn", owner: "tag" },
  { pattern: /^banners$/, audience: "signedIn", owner: "tag", accept: "image/*,video/mp4" },
  {
    pattern: new RegExp(`^(?:gallery|gallery-originals)/(${ID})$`),
    audience: "signedIn",
    owner: "dir",
    accept: RASTER_IMAGES,
  },
  { pattern: /^applications\/[^/]+$/, audience: "signedIn", owner: "tag" },
];

/** What may be uploaded to `dir` (no `uploads/` scope, no trailing slash), or null when nothing may. */
export function uploadPurposeFor(dir: string): UploadPurpose | null {
  for (const rule of RULES) {
    const m = rule.pattern.exec(dir);
    if (!m) continue;
    return {
      audience: rule.audience,
      owner: rule.owner,
      ...(rule.owner === "dir" ? { ownerId: m[1] } : {}),
      ...(rule.audience === "enrolledStudent" ? { assignmentId: m[1] } : {}),
      ...(rule.baseDir ? { baseDir: rule.baseDir(m) } : {}),
      ...(rule.accept ? { accept: rule.accept } : {}),
    };
  }
  return null;
}

/** `${filename}` in a key makes S3's POST policy sign a whole prefix instead of one key. */
export function hasUnsafeKeyChars(key: string): boolean {
  return /[${}\\\p{Cc}]/u.test(key);
}

/** The directory and object name a client asked for, or null when the key isn't a plain path. */
export function splitRequestedKey(key: string): { dir: string; name: string } | null {
  if (hasUnsafeKeyChars(key)) return null;
  const segments = key.replace(/^\/+/, "").replace(/^uploads\//, "").split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return null;
  const name = segments.pop()!;
  if (segments.length === 0) return null;
  return { dir: segments.join("/"), name };
}

function ownerTag(userId: string): string {
  return userId.replace(/[^A-Za-z0-9]/g, (c) => `-${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** The file name inside a stored key's last segment, without the uuid and owner tag in front of it. */
export function uploadedFileName(name: string): string {
  const tagged = TAGGED_NAME.exec(name);
  if (!tagged) return name.replace(UUID_DASH, "");
  const rest = name.slice(tagged[0].length);
  return tagged[0].endsWith(".") ? `.${rest}` : rest;
}

/** The file name a client put in its key, without the uuid the client made up. */
export function requestedFileName(name: string): string {
  return name.replace(LEADING_UUID, "");
}

/** A fresh key under `uploads/<dir>/`. The client's name only contributes a sanitized suffix. */
export function mintUploadKey(
  dir: string,
  clientName: string,
  ownerId: string | null,
  uuid: string = crypto.randomUUID(),
): string {
  const rest = requestedFileName(clientName).replace(/[^A-Za-z0-9._-]/g, "_").slice(-120);
  const extensionOnly = rest.startsWith(".");
  const suffix = rest || "file";
  const name = ownerId
    ? `${uuid}-u_${ownerTag(ownerId)}${extensionOnly ? suffix : `_${suffix}`}`
    : extensionOnly
      ? `${uuid}${suffix}`
      : `${uuid}-${suffix}`;
  return `uploads/${dir}/${name}`;
}

function splitStoredKey(key: string): { dir: string; name: string } | null {
  if (!key.startsWith("uploads/")) return null;
  return splitRequestedKey(key);
}

/** The owner tag on a minted key's name, or null for a key that carries none (older uploads, anonymous form files). */
export function uploadKeyOwnerTag(key: string): string | null {
  const parts = splitStoredKey(key);
  return parts ? (TAGGED_NAME.exec(parts.name)?.[1] ?? null) : null;
}

/** True when the presign route minted `key` for this user, directly inside one of `dirs`. */
export function isUploadKeyIssuedTo(key: string, userId: string, dirs: string | string[]): boolean {
  const parts = splitStoredKey(key);
  if (!parts || ![dirs].flat().includes(parts.dir)) return false;
  return TAGGED_NAME.exec(parts.name)?.[1] === ownerTag(userId);
}

/** True when `key` is tagged for someone other than `userId`. Untagged keys are nobody's. */
export function isUploadKeyIssuedToSomeoneElse(key: string, userId: string | null): boolean {
  const tag = uploadKeyOwnerTag(key);
  return tag !== null && (userId === null || tag !== ownerTag(userId));
}

const FILE_STORE_ROOTS = new Set(["drive-files", "lab-files", "project-files", "offering", "certificate-templates"]);
const COPY_ROOT = new RegExp(`^${UUID}$`, "i");

/** A file row pointing outside these roots points at another feature's object, which a purge must leave alone. */
export function isFileStoreKey(key: string): boolean {
  const parts = splitStoredKey(key);
  if (!parts) return false;
  const root = parts.dir.split("/")[0];
  return FILE_STORE_ROOTS.has(root) || COPY_ROOT.test(root);
}

const SUBMISSION_KEY = /^uploads\/education\/submissions\/([^/]*)(?:\/|$)/;

/** The assignment a key sits under in the submission folder, after resolving `.`, `..` and empty segments; null outside it. */
export function submissionAssignmentIdForKey(key: string): string | null {
  const scoped = `uploads/${resolveKeySegments(key).replace(/^uploads\//, "")}`;
  return SUBMISSION_KEY.exec(scoped)?.[1] ?? null;
}
