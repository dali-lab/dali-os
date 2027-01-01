import type { SelectOption } from "~/components/ui/floating";
import { formatDateShort } from "~/lib/display";

export type BindableForm = {
  id: string;
  name: string;
  published: boolean;
  createdAt: string | Date;
  usedBy: string[];
  lastUsedBy: string[];
  /** Null on a form that is or was used, where the row says that instead. */
  questionCount: number | null;
};

function placesText(places: string[]): string {
  return places.length > 1 ? `${places[0]} and ${places.length - 1} more` : places[0];
}

export function formPickerDetail(form: BindableForm): string {
  const status = form.published ? [] : ["Unpublished"];
  if (form.usedBy.length > 0) return [`Used by ${placesText(form.usedBy)}`, ...status].join(" · ");
  if (form.lastUsedBy.length > 0) return [`Last used by ${placesText(form.lastUsedBy)}`, ...status].join(" · ");
  const count = form.questionCount;
  return [
    "Not used",
    ...status,
    ...(count === null ? [] : [`${count} ${count === 1 ? "question" : "questions"}`]),
    formatDateShort(form.createdAt),
  ].join(" · ");
}

export function formPickerOptions(forms: BindableForm[]): SelectOption[] {
  return forms.map((f) => ({
    value: f.id,
    label: f.name,
    description: formPickerDetail(f),
    keywords: [...f.usedBy, ...f.lastUsedBy].join(" "),
  }));
}
