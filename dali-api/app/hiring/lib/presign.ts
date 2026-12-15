import type { Question } from "~/types";
import { parseFileAnswer } from "~/forms/lib/form-answers";
import { getDownloadUrl } from "~/lib/s3.server";

// Replace raw S3 keys for `file`-type answers with short-lived presigned
// download URLs so reviewer-side viewers can render real download links. A
// multi-file answer comes back as a JSON array with one URL per file. If
// presigning a key throws (e.g. transient S3 error), that raw key is kept so
// the loader still returns something the UI can render.
export async function presignAnswers(
  questions: Question[],
  answers: Record<string, string>,
): Promise<Record<string, string>> {
  const result = { ...answers };
  for (const q of questions) {
    if (q.type !== "file") continue;
    const keys = parseFileAnswer(answers[q.key]);
    if (keys.length === 0) continue;
    const urls = await Promise.all(
      keys.map(async (key) => {
        try {
          return await getDownloadUrl(key, 900);
        } catch {
          return key;
        }
      }),
    );
    result[q.key] = urls.length === 1 ? urls[0] : JSON.stringify(urls);
  }
  return result;
}
