type Json = Record<string, unknown>;

export function hubDocPath(hubId: string, docId: string): string {
  return `/resources/${hubId}/docs/${docId}`;
}

export function docIdFromHref(href: unknown): string | null {
  if (typeof href !== "string") return null;
  let url: URL;
  try {
    url = new URL(href, "http://local.invalid");
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const match = /^\/documents\/([^/]+)\/?$/.exec(url.pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

function mapInlineList(list: unknown[], fn: (node: Json) => Json): unknown[] {
  return list.map((node) => (isObject(node) ? fn(node) : node));
}

function mapContent(content: unknown, fn: (node: Json) => Json): unknown {
  if (Array.isArray(content)) return mapInlineList(content, fn);
  if (isObject(content) && Array.isArray(content.rows)) {
    return {
      ...content,
      rows: content.rows.map((row) =>
        isObject(row) && Array.isArray(row.cells)
          ? {
              ...row,
              cells: row.cells.map((cell) =>
                Array.isArray(cell)
                  ? mapInlineList(cell, fn)
                  : isObject(cell)
                    ? { ...cell, content: mapContent(cell.content, fn) }
                    : cell,
              ),
            }
          : row,
      ),
    };
  }
  return content;
}

function mapBlocks(blocks: unknown, fn: (node: Json) => Json): unknown[] {
  if (!Array.isArray(blocks)) return [];
  return blocks.map((block) => {
    if (!isObject(block)) return block;
    const out: Json = { ...block };
    if ("content" in block) out.content = mapContent(block.content, fn);
    if ("children" in block) out.children = mapBlocks(block.children, fn);
    return out;
  });
}

function inlineDocId(node: Json): string | null {
  if (node.type === "link") return docIdFromHref(node.href);
  if (node.type === "pageMention" && isObject(node.props) && typeof node.props.pageId === "string") {
    return node.props.pageId || null;
  }
  return null;
}

export function extractHubDocIds(contentJson: unknown): string[] {
  const seen = new Set<string>();
  const collect = (node: Json): Json => {
    const id = inlineDocId(node);
    if (id) seen.add(id);
    if (node.type === "link" && Array.isArray(node.content)) mapInlineList(node.content, collect);
    return node;
  };
  mapBlocks(contentJson, collect);
  return [...seen];
}

export function rewriteHubDocLinks(blocks: unknown, hubId: string, ids: ReadonlySet<string>): unknown[] {
  return mapBlocks(blocks, (node) => {
    if (node.type !== "link") return node;
    const id = docIdFromHref(node.href);
    return id && ids.has(id) ? { ...node, href: hubDocPath(hubId, id) } : node;
  });
}

export function isBlankDoc(blocks: unknown): boolean {
  if (!Array.isArray(blocks)) return true;
  return blocks.every((block) => {
    if (!isObject(block) || block.type !== "paragraph") return false;
    const content = block.content;
    const empty = Array.isArray(content) ? content.every((n) => isObject(n) && n.type === "text" && !String(n.text ?? "").trim()) : !content;
    return empty && isBlankDoc(block.children ?? []);
  });
}
