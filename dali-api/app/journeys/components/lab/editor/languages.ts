export interface FileType {
  label: string;
  language: "html" | "css" | "javascript" | "json" | "markdown" | null;
}

const HTML: FileType = { label: "HTML", language: "html" };
const JAVASCRIPT: FileType = { label: "JavaScript", language: "javascript" };
const PLAIN: FileType = { label: "Plain text", language: null };

const TYPES: Record<string, FileType> = {
  html: HTML,
  htm: HTML,
  svg: { label: "SVG", language: "html" },
  css: { label: "CSS", language: "css" },
  js: JAVASCRIPT,
  mjs: JAVASCRIPT,
  json: { label: "JSON", language: "json" },
  md: { label: "Markdown", language: "markdown" },
};

export const fileType = (path: string): FileType => TYPES[path.split(".").pop()?.toLowerCase() ?? ""] ?? PLAIN;
