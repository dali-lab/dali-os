import type { Question } from "~/types";
import { fileAnswerName, parseFileAnswer } from "~/forms/lib/form-answers";
import type { FormAnswerRow } from "~/forms/lib/answer-rows.server";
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

// File links on shared answer rows, for answers whose keys the upload route
// won't serve. A file whose presign fails stays listed by name without a link.
export async function presignAnswerRows(rows: FormAnswerRow[]): Promise<FormAnswerRow[]> {
  return Promise.all(
    rows.map(async (row) => {
      if (!row.files?.length) return row;
      const files = await Promise.all(
        row.files.map(async (file) => {
          try {
            return { ...file, href: await getDownloadUrl(file.key, 900) };
          } catch {
            return { ...file, href: null };
          }
        }),
      );
      return { ...row, files };
    }),
  );
}

/** For blind review, whose file answers are already addresses on our own site. */
export function ownAddressRows(rows: FormAnswerRow[]): FormAnswerRow[] {
  return rows.map((row) =>
    row.files
      ? { ...row, files: row.files.map((f) => ({ ...f, name: fileAnswerName(f.key.split("?")[0]), href: f.key })) }
      : row,
  );
}
