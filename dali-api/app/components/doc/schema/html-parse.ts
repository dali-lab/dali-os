import { DOMParser, type Fragment, type Schema } from "prosemirror-model";

export function parseCallout(el: HTMLElement): { emoji?: string } | undefined {
  if (!el.classList.contains("dali-callout") && !el.hasAttribute("data-callout")) return undefined;
  const emoji = el.getAttribute("data-emoji") || el.querySelector(":scope > span")?.textContent?.trim();
  return emoji ? { emoji } : {};
}

export function parseCalloutContent({ el, schema }: { el: HTMLElement; schema: Schema }): Fragment | undefined {
  const body = el.querySelector<HTMLElement>(":scope > .dali-callout__body") ?? el.querySelector<HTMLElement>(":scope > div");
  if (!body) return undefined;
  return DOMParser.fromSchema(schema).parse(body, { topNode: schema.nodes.paragraph!.create(), preserveWhitespace: true }).content;
}

export function parseEmbed(el: HTMLElement): { url: string; title: string } | undefined {
  if (el.tagName !== "DIV" || !el.classList.contains("dali-embed")) return undefined;
  return { url: el.getAttribute("data-url") ?? "", title: el.getAttribute("data-title") ?? "" };
}

export function parseTask(el: HTMLElement): { taskId: string; label: string; projectId: string } | undefined {
  const taskId = el.getAttribute("data-task-id");
  if (!taskId || !el.classList.contains("dali-task")) return undefined;
  return { taskId, label: el.getAttribute("data-label") ?? "", projectId: el.getAttribute("data-project-id") ?? "" };
}

export function parseComponent(el: HTMLElement): { kind: string; data: string } | undefined {
  const kind = el.classList.contains("dali-cmp") ? el.getAttribute("data-component") : null;
  if (!kind) return undefined;
  return { kind, data: el.getAttribute("data-data") ?? "" };
}
