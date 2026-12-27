import { formatDateShort } from "~/lib/display";
import type { NoteFace } from "~/calendar/components/NoteFaces";

export type NoteMeetingInfo = {
  /** Set when only the people invited can open the notebook. */
  restricted: { total: number; people: NoteFace[] } | null;
  /** The notebook the meeting's later pages go to, when it keeps one. */
  rule: {
    meetingId: string;
    notebookTitle: string;
    setByName: string | null;
    setAt: string | null;
    canStop: boolean;
  } | null;
};

export function restrictedLine(total: number): string {
  return total === 1 ? "Only 1 person can open it." : `Only these ${total} people can open it.`;
}

export function ruleLine(rule: NonNullable<NoteMeetingInfo["rule"]>): string {
  const base = `New pages go to ${rule.notebookTitle}.`;
  if (!rule.setByName || !rule.setAt) return base;
  return `${base} Set by ${rule.setByName} on ${formatDateShort(rule.setAt)}.`;
}

export type SeriesOfferPayload = {
  meetingId: string;
  meetingTitle: string | null;
  notebookId: string;
  notebookTitle: string;
  occurrenceStart: string | null;
};

/** The series offer a move response carries, or null when it carries none. */
export function seriesOfferOf(data: Record<string, unknown> | undefined): SeriesOfferPayload | null {
  const offer = data?.seriesOffer as Partial<SeriesOfferPayload> | undefined;
  if (!offer || typeof offer.meetingId !== "string" || typeof offer.notebookId !== "string") return null;
  return {
    meetingId: offer.meetingId,
    meetingTitle: offer.meetingTitle ?? null,
    notebookId: offer.notebookId,
    notebookTitle: offer.notebookTitle ?? "that notebook",
    occurrenceStart: offer.occurrenceStart ?? null,
  };
}
