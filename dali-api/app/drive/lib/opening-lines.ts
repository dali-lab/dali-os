export const OPENING_CHARS = 800;
const MAX_LINES = 8;
const MAX_LINE_CHARS = 120;

const ONLY_AN_ADDRESS = /^(https?:\/\/|\/)\S*$/;
const NAMED_FILE = /\((https?:\/\/|\/)\S*\)?$/;

/** The first lines of a document's indexed text, without the lines that only name a file or picture. */
export function openingLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !ONLY_AN_ADDRESS.test(line) && !NAMED_FILE.test(line))
    .slice(0, MAX_LINES)
    .map((line) => line.slice(0, MAX_LINE_CHARS));
}
