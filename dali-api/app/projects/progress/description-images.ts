export type DescriptionImage = { alt: string; src: string };

const IMAGE = String.raw`!\[[^\]\n]*\]\(\/api\/upload\/raw\?key=\S+\)`;
const TRAILING_IMAGES = new RegExp(String.raw`(^|\n\n)(${IMAGE}(?:\n${IMAGE})*)$`);

export function splitDescription(value: string): { text: string; images: DescriptionImage[] } {
  const match = TRAILING_IMAGES.exec(value);
  if (!match) return { text: value, images: [] };
  const images = match[2]!.split("\n").map((line) => {
    const [, alt, src] = /^!\[([^\]]*)\]\((.*)\)$/.exec(line)!;
    return { alt: alt!, src: src! };
  });
  return { text: value.slice(0, match.index), images };
}

export function joinDescription(text: string, images: readonly DescriptionImage[]): string {
  if (images.length === 0) return text;
  const block = images.map((i) => `![${i.alt}](${i.src})`).join("\n");
  return text ? `${text}\n\n${block}` : block;
}

export function imageFor(fileName: string, src: string): DescriptionImage {
  return {
    alt: fileName.replace(/[[\]\r\n]/g, " ").trim(),
    src: src.replace(/\(/g, "%28").replace(/\)/g, "%29"),
  };
}
