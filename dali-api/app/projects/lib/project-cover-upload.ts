import { imageThumb } from "~/components/doc/upload";
import { uploadFileToS3AtKey } from "~/lib/upload-client";
import { projectCoverThumbKey } from "./project-cover";

/** Upload a cover's small copy next to it. Cards fall back to the full cover, so a failure is ignored. */
export async function uploadProjectCoverThumb(coverKey: string, image: Blob): Promise<void> {
  const key = projectCoverThumbKey(coverKey);
  if (!key) return;
  const thumb = await imageThumb(image).catch(() => null);
  if (thumb) await uploadFileToS3AtKey(thumb, key).catch(() => null);
}
