import type { Question } from "~/types";
import { fileAnswerName, isLayoutOnly, parseFileAnswer } from "~/forms/lib/form-answers";
import { visibleQuestions } from "~/forms/lib/form-logic";
import { resolveReferenceLabelsById, resolveReferenceOptions } from "./reference-sources";

// Stored answers → readable output for the responses table, detail views, and
// CSV export. A question a rule hid has no row, so the detail view leaves it
// out while the CSV keeps its (blank) column. Reference answers store ids; map them back to the source's
// current labels, falling back to the raw id when the option is gone.

export type FormAnswerRow = {
  key: string;
  label: string;
  value: string;
  files?: { name: string; key: string }[];
  kind?: "url" | "skills";
};

export type ResponseColumn = { key: string; label: string };

// Reference options are label maps keyed by question key. Resolution hits the
// DB per source, so buildReferenceLabelMaps dedupes by (source, termId) —
// grids format hundreds of submissions against the same handful of questions.
type ReferenceLabelMaps = Map<string, Map<string, string>>;

export async function buildReferenceLabelMaps(
  questions: Question[],
): Promise<ReferenceLabelMaps> {
  const bySourceTerm = new Map<string, Map<string, string>>();
  const byQuestionKey: ReferenceLabelMaps = new Map();
  for (const q of questions) {
    if (q.type !== "reference") continue;
    const cacheKey = `${q.data.referenceSource}|${q.data.referenceTermId ?? ""}`;
    let labels = bySourceTerm.get(cacheKey);
    if (!labels) {
      const options = await resolveReferenceOptions(q.data.referenceSource, {
        termId: q.data.referenceTermId,
      });
      labels = new Map(options.map((o) => [o.value, o.label]));
      bySourceTerm.set(cacheKey, labels);
    }
    byQuestionKey.set(q.key, labels);
  }
  return byQuestionKey;
}

// Labels for the ids the answers actually hold, per question key. Unlike
// buildReferenceLabelMaps this does not depend on what the viewer could pick, so
// member-scoped sources and archived or private projects still resolve.
export async function buildAnswerLabelMaps(
  questions: Question[],
  answerSets: ReadonlyArray<Record<string, unknown>>,
): Promise<ReferenceLabelMaps> {
  const idsBySource = new Map<string, Set<string>>();
  for (const q of questions) {
    if (q.type !== "reference" || !q.data.referenceSource) continue;
    const ids = idsBySource.get(q.data.referenceSource) ?? new Set<string>();
    for (const answers of answerSets) {
      const raw = answers[q.key];
      if (typeof raw === "string" && raw) ids.add(raw);
    }
    idsBySource.set(q.data.referenceSource, ids);
  }
  const bySource = new Map<string, Map<string, string>>();
  await Promise.all(
    [...idsBySource].map(async ([source, ids]) => {
      bySource.set(source, await resolveReferenceLabelsById(source, [...ids]));
    }),
  );
  const byQuestionKey: ReferenceLabelMaps = new Map();
  for (const q of questions) {
    if (q.type !== "reference" || !q.data.referenceSource) continue;
    byQuestionKey.set(q.key, bySource.get(q.data.referenceSource) ?? new Map());
  }
  return byQuestionKey;
}

const URL_TYPES: ReadonlySet<Question["type"]> = new Set(["github_url", "figma_url", "drive_url"]);

function answerKind(type: Question["type"]): FormAnswerRow["kind"] {
  if (URL_TYPES.has(type)) return "url";
  if (type === "skills_rating") return "skills";
  return undefined;
}

export function formatAnswerValue(
  q: Question,
  raw: unknown,
  refLabels?: Map<string, string>,
): string {
  if (raw == null || raw === "") return "";
  if (q.type === "file") return parseFileAnswer(raw).map(fileAnswerName).join(", ");
  if (q.type === "reference" && typeof raw === "string") {
    return refLabels?.get(raw) ?? raw;
  }
  if (Array.isArray(raw)) return raw.map(String).join(", ");
  if (typeof raw === "object") return JSON.stringify(raw);
  return String(raw);
}

function answerRows(
  questions: Question[],
  answers: Record<string, unknown>,
  refLabels: ReferenceLabelMaps,
): FormAnswerRow[] {
  return visibleQuestions(questions, answers)
    .filter((q) => !isLayoutOnly(q.type))
    .map((q) => ({
      key: q.key,
      label: q.data.label,
      value: formatAnswerValue(q, answers[q.key], refLabels.get(q.key)),
      ...(answerKind(q.type) ? { kind: answerKind(q.type) } : {}),
      ...(q.type === "file"
        ? { files: parseFileAnswer(answers[q.key]).map((key) => ({ name: fileAnswerName(key), key })) }
        : {}),
    }));
}

export async function formAnswerRows(
  questions: Question[],
  answers: Record<string, unknown>,
): Promise<FormAnswerRow[]> {
  return answerRows(questions, answers, await buildAnswerLabelMaps(questions, [answers]));
}

// Column set for a multi-version response grid: the union of question keys
// across versions, in the newest version's order with older-only keys
// appended (newest-first iteration, first-seen key wins label and position).
export function unionResponseColumns(
  versions: ReadonlyArray<{ versionNumber: number; questions: Question[] }>,
): ResponseColumn[] {
  const seen = new Set<string>();
  const columns: ResponseColumn[] = [];
  const newestFirst = [...versions].sort(
    (a, b) => b.versionNumber - a.versionNumber,
  );
  for (const v of newestFirst) {
    for (const q of v.questions) {
      if (isLayoutOnly(q.type) || seen.has(q.key)) continue;
      seen.add(q.key);
      columns.push({ key: q.key, label: q.data.label });
    }
  }
  return columns;
}

// Every question any version asked, as the full Question: newest version's
// definition and order first, older-only questions appended.
export function unionQuestions(
  versions: ReadonlyArray<{ versionNumber: number; questions: Question[] }>,
): Question[] {
  const seen = new Set<string>();
  const out: Question[] = [];
  const newestFirst = [...versions].sort((a, b) => b.versionNumber - a.versionNumber);
  for (const v of newestFirst) {
    for (const q of v.questions) {
      if (isLayoutOnly(q.type) || seen.has(q.key)) continue;
      seen.add(q.key);
      out.push(q);
    }
  }
  return out;
}

// Shared path for the responses table loader and the CSV export. Each
// submission's rows come from its OWN version's questions, so a key a version
// never asked simply has no row — grid cells fall back to blank.
export async function buildResponseGrid(
  submissions: ReadonlyArray<{
    formVersion: { versionNumber: number; questions: Question[] };
    answers: Record<string, unknown>;
  }>,
): Promise<{ columns: ResponseColumn[]; rowsBySubmission: FormAnswerRow[][] }> {
  const versionsByNumber = new Map<
    number,
    { versionNumber: number; questions: Question[] }
  >();
  for (const s of submissions) {
    versionsByNumber.set(s.formVersion.versionNumber, s.formVersion);
  }
  const versions = [...versionsByNumber.values()];
  const columns = unionResponseColumns(versions);
  const refLabels = await buildAnswerLabelMaps(
    versions.flatMap((v) => v.questions),
    submissions.map((s) => s.answers),
  );
  const rowsBySubmission = submissions.map((s) =>
    answerRows(s.formVersion.questions, s.answers, refLabels),
  );
  return { columns, rowsBySubmission };
}

// CSV assembly (header + data rows) for rowsToCsv. Pure so escaping and
// column composition are unit-testable without the route.
export function responsesCsvRows(
  columns: ResponseColumn[],
  responses: ReadonlyArray<{
    name: string;
    email: string | null;
    createdAt: string;
    versionNumber: number;
    slot: string | null;
    rows: FormAnswerRow[];
  }>,
  opts: { includeSlot: boolean },
): string[][] {
  const header = [
    "Name",
    "Email",
    "Submitted at",
    "Version",
    ...(opts.includeSlot ? ["Slot"] : []),
    ...columns.map((c) => c.label),
  ];
  const dataRows = responses.map((r) => {
    const values = new Map(r.rows.map((row) => [row.key, row.value]));
    return [
      r.name,
      r.email ?? "",
      r.createdAt,
      String(r.versionNumber),
      ...(opts.includeSlot ? [r.slot ?? ""] : []),
      ...columns.map((c) => values.get(c.key) ?? ""),
    ];
  });
  return [header, ...dataRows];
}
