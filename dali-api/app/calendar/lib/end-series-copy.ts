import type { LockReason } from "~/calendar/lib/series-end";

export type ChoiceDetailInput = {
  lastLabel: string | null;
  bumpedLabel: string | null;
  bumpReason: LockReason | string | null;
  nothingToEnd: boolean;
};

export function choiceDetail(option: ChoiceDetailInput | undefined, suffix?: string): string | undefined {
  if (!option) return undefined;
  const last = option.lastLabel ? `${option.lastLabel}.` : "No meetings before then.";
  if (option.bumpedLabel) {
    return `${last} ${option.bumpedLabel} already has ${option.bumpReason}, so it ends after ${option.bumpedLabel} instead.`;
  }
  if (option.nothingToEnd) return `${last} The series already ends by then.`;
  return suffix ? `${last} ${suffix}` : last;
}
