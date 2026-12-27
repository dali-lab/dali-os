import { describe, expect, it } from "vitest";
import { appSourceFiles, diffAgainstBaseline, isSortedUnique, readAppFile } from "./lib/source";
import { SERVER_BUILT_UPLOAD_KEYS, SIGNED_URL_CALLERS, SIGNER_MODULE } from "./storage-signers.allowlist";

const ALLOWLIST = "app/__tests__/guards/storage-signers.allowlist.ts";
const GUIDE = "See /docs/contributing/security-guards (app/docs/pages/contributing/security-guards.md).";

const RAW_SIGNER = /@aws-sdk\/|\b(getSignedUrl|createPresignedPost|S3Client)\b/;
const SIGNED_URL_HELPER = /\b(getUploadPost|getDownloadUrl)\b/;
const UPLOAD_SIGNER = /\bgetUploadPost\b/;
const KEY_MINT = /import\s*\{[^}]*\bmintUploadKey\b[^}]*\}\s*from\s*["'](~\/lib\/upload-keys|\.{1,2}\/[\w./-]*upload-keys)["']/;

const files = appSourceFiles().filter((file) => file !== SIGNER_MODULE);
const matching = (pattern: RegExp) => files.filter((file) => pattern.test(readAppFile(file)));

describe("storage signing", () => {
  it("exports the helpers this guard watches", () => {
    const signer = readAppFile(SIGNER_MODULE);
    expect(signer).toMatch(/export async function getUploadPost\b/);
    expect(signer).toMatch(/export async function getDownloadUrl\b/);
    const signedExports = [...signer.matchAll(/export (?:async )?function (\w+)[^]*?\n}/g)]
      .filter(([body]) => /\b(getSignedUrl|createPresignedPost)\(/.test(body))
      .map(([, name]) => name)
      .sort();
    expect(
      signedExports,
      `${SIGNER_MODULE} exports a new function that signs a URL. Add it to SIGNED_URL_HELPER in app/__tests__/guards/storage-signers.test.ts so its callers are watched.`,
    ).toEqual(["getDownloadUrl", "getUploadPost"]);
  });

  it("keeps the storage SDK inside one module", () => {
    expect(
      matching(RAW_SIGNER),
      [
        `Only app/${SIGNER_MODULE} may import the AWS SDK or call its signing functions.`,
        "Fix: call getUploadPost or getDownloadUrl from that module, or add a helper there, so the key checks and size limits stay in one place.",
        GUIDE,
      ].join("\n"),
    ).toEqual([]);
  });

  it("has no new caller of the signed URL helpers", () => {
    const { added, fixed } = diffAgainstBaseline(matching(SIGNED_URL_HELPER), SIGNED_URL_CALLERS);
    expect(
      added,
      [
        "These files now sign an upload or download URL for a stored object.",
        "A signed URL works for anyone who holds it, so the caller must first check that this viewer may read or write this exact object.",
        "Fix: reuse an existing caller that already makes that check (the presign routes, the file download routes, photo.ts).",
        `If a new caller is right, add the file to SIGNED_URL_CALLERS in ${ALLOWLIST} and say in the pull request how access to the key is checked.`,
        GUIDE,
      ].join("\n"),
    ).toEqual([]);
    expect(fixed, `These files no longer sign URLs. Remove them from SIGNED_URL_CALLERS in ${ALLOWLIST}.`).toEqual([]);
    expect(isSortedUnique(SIGNED_URL_CALLERS), `Keep SIGNED_URL_CALLERS in ${ALLOWLIST} sorted, with no repeats.`).toBe(true);
  });

  it("signs uploads only for keys minted on the server", () => {
    const uploadSigners = matching(UPLOAD_SIGNER);
    const unminted = uploadSigners.filter(
      (file) => !KEY_MINT.test(readAppFile(file)) && !Object.hasOwn(SERVER_BUILT_UPLOAD_KEYS, file),
    );
    expect(
      unminted,
      [
        "These files sign an upload without minting the key through app/lib/upload-keys.ts.",
        "Fix: build the key with mintUploadKey (import it from ~/lib/upload-keys) so the folder, uploader and uuid come from the server, never from the request.",
        GUIDE,
      ].join("\n"),
    ).toEqual([]);
    const stale = Object.keys(SERVER_BUILT_UPLOAD_KEYS).filter(
      (file) => !uploadSigners.includes(file) || KEY_MINT.test(readAppFile(file)),
    );
    expect(stale, `These files no longer build their own upload key. Remove them from SERVER_BUILT_UPLOAD_KEYS in ${ALLOWLIST}.`).toEqual([]);
  });
});
