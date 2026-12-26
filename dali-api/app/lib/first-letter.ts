const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The first whole character of a name, in capitals. An emoji or a flag counts as one. */
export function firstLetter(name: string): string {
  const [first] = segmenter.segment(name.trim());
  return (first?.segment ?? "").toUpperCase();
}
