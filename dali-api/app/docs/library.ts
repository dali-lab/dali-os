import nav from "./pages/nav.json";
import { parseDocPage, type DocNavFile, type DocPage } from "./model";

const FILES = import.meta.glob<string>("./pages/**/*.md", { query: "?raw", import: "default", eager: true });

export const DOC_NAV: DocNavFile = nav;

export function loadDocPages(files: Record<string, string> = FILES): Map<string, DocPage> {
  return new Map(
    Object.entries(files).map(([path, raw]) => {
      const slug = path.replace(/^\.\/pages\//, "").replace(/\.md$/, "");
      return [slug, parseDocPage(slug, raw)] as const;
    }),
  );
}

let cached: Map<string, DocPage> | null = null;
export function docPages(): Map<string, DocPage> {
  cached ??= loadDocPages();
  return cached;
}

export const findDocPage = (slug: string): DocPage | null => docPages().get(slug) ?? null;
