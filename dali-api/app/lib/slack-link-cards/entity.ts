import type { EntityCustomField, EntityMetadata } from "@slack/web-api";
import { linkTargetPath, type LinkTarget } from "./link-target";

const MAX_TEXT = 1500;

/** What everyone in the conversation sees: never more than a title, a date and a project. */
export type LinkCard = {
  title: string;
  date?: { label: string; at: Date } | null;
  project?: string | null;
  /** Only for documents that are already public. */
  imageUrl?: string | null;
};

/** What the side panel adds, for one person who can open the item. */
export type LinkDetails = {
  summary?: string | null;
  facts?: Array<{ label: string; value: string | null | undefined }>;
  decisions?: string[];
  tasks?: string[];
};

const DISPLAY_TYPE: Record<LinkTarget["kind"], string> = {
  document: "Document",
  meeting: "Meeting",
  project: "Project",
  task: "Task",
};

const clip = (text: string) => (text.length <= MAX_TEXT ? text : `${text.slice(0, MAX_TEXT - 1).trimEnd()}…`);

const textField = (label: string, value: string, long = false): EntityCustomField => ({
  key: label.toLowerCase().replace(/\W+/g, "_"),
  label,
  type: "string",
  value: clip(value),
  ...(long ? { long: true } : {}),
});

const list = (items: string[]) => items.map((item) => `• ${item}`).join("\n");

export function buildEntity(input: {
  target: LinkTarget;
  card: LinkCard;
  details?: LinkDetails;
  origin: string;
  postedUrl?: string;
}): EntityMetadata {
  const { target, card, details, origin, postedUrl } = input;
  const fields: EntityCustomField[] = [
    ...(card.date
      ? [
          {
            key: "date",
            label: card.date.label,
            type: "slack#/types/timestamp",
            value: Math.floor(card.date.at.getTime() / 1000),
          },
        ]
      : []),
    ...(card.project ? [textField("Project", card.project)] : []),
    ...(details?.facts ?? []).flatMap((f) => (f.value ? [textField(f.label, f.value)] : [])),
    ...(details?.summary ? [textField("Summary", details.summary, true)] : []),
    ...(details?.decisions?.length ? [textField("Decisions", list(details.decisions), true)] : []),
    ...(details?.tasks?.length ? [textField("Tasks", list(details.tasks), true)] : []),
    ...(card.imageUrl
      ? [
          {
            key: "preview",
            label: "Preview",
            type: "slack#/types/image",
            image_url: card.imageUrl,
            alt_text: `Preview of ${card.title}`,
          },
        ]
      : []),
  ];
  return {
    entity_type: "slack#/entities/item",
    entity_payload: {
      attributes: {
        title: { text: card.title },
        display_type: DISPLAY_TYPE[target.kind],
        product_name: "DALI OS",
        product_icon: { alt_text: "DALI OS", url: `${origin}/icon-blue.png` },
      },
      custom_fields: fields,
      display_order: fields.map((f) => f.key),
    },
    external_ref: { id: `${target.kind}:${target.id}`, type: target.kind },
    url: `${origin}${linkTargetPath(target)}`,
    ...(postedUrl ? { app_unfurl_url: postedUrl } : {}),
  };
}
