import { APPLICATION_TZ, formatDateShortInZone, formatDateTimeInZone } from "~/lib/timezone";
import type { KnownBlock } from "@slack/web-api";
import { formatTimeOnly } from "~/lib/display";

const MAX_PART = 200;

/** A moment, shown in each reader's own time zone. */
export type CardTime = { at: Date; end?: Date; dayOnly?: boolean };
export type CardPart = string | CardTime | null | undefined;

export type LinkCard = {
  kind: "Document" | "Whiteboard" | "Slides" | "File" | "Meeting notes" | "Notebook" | "Meeting" | "Project" | "Task";
  title: string;
  lines: CardPart[][];
  link?: { text: string; url: string } | null;
  imageUrl?: string | null;
};

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

const tidy = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return escape(flat.length <= MAX_PART ? flat : `${flat.slice(0, MAX_PART - 1).trimEnd()}…`);
};

const slackDate = (at: Date, format: string, fallback: string) =>
  `<!date^${Math.floor(at.getTime() / 1000)}^${format}|${fallback}>`;

function timeText({ at, end, dayOnly }: CardTime): string {
  if (dayOnly) return slackDate(at, "{date_short}", formatDateShortInZone(at, APPLICATION_TZ));
  const start = slackDate(at, "{date_short} at {time}", formatDateTimeInZone(at, APPLICATION_TZ));
  return end ? `${start} – ${slackDate(end, "{time}", formatTimeOnly(end))}` : start;
}

const lineText = (parts: CardPart[]) =>
  parts
    .map((part) => (part ? (typeof part === "string" ? tidy(part) : timeText(part)) : ""))
    .filter(Boolean)
    .join(" · ");

export function buildCardBlocks(card: LinkCard, url: string, origin: string): KnownBlock[] {
  const text = [
    `*<${url}|${tidy(card.title)}>*`,
    ...card.lines.map(lineText).filter(Boolean),
    ...(card.link ? [`*<${card.link.url}|${tidy(card.link.text)}>*`] : []),
  ].join("\n");
  return [
    {
      type: "context",
      elements: [
        { type: "image", image_url: `${origin}/icon-blue.png`, alt_text: "DALI OS" },
        { type: "mrkdwn", text: `*DALI OS* · ${card.kind}` },
      ],
    },
    { type: "section", text: { type: "mrkdwn", text } },
    ...(card.imageUrl
      ? [{ type: "image" as const, image_url: card.imageUrl, alt_text: `The start of ${card.title}`.slice(0, 500) }]
      : []),
  ];
}
