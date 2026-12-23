import { previewDescription } from "~/drive/lib/note-preview";
import { formatDateShort } from "~/lib/display";

/** The line under a form's name in a link preview: when it closes, then how it starts. */
export function formPreviewText(description: unknown, closesAt?: Date | null): string {
  const intro = Array.isArray(description) ? previewDescription(description) : null;
  const closes = closesAt && `Open until ${formatDateShort(closesAt)}.`;
  return [closes, intro].filter(Boolean).join(" ") || "Fill out this form for DALI Lab.";
}
