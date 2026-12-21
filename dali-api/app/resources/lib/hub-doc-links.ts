type Json = Record<string, unknown>;

export function hubDocPath(hubId: string, docId: string): string {
  return `/resources/${hubId}/docs/${docId}`;
}

export function docIdFromHref(href: unknown): string | null {
  if (typeof href !== "string") return null;
  const trimmed = href.trim();
  const withScheme = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\//i.test(trimmed) ? `https://${trimmed}` : trimmed;
  let url: URL;
  try {
    url = new URL(withScheme, "http://local.invalid");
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

type HrefFn = (href: string) => string;

function mapComponentData(data: unknown, onHref: HrefFn): unknown {
  if (typeof data !== "string" || !data) return data;
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return data;
  }
  if (!isObject(raw)) return data;
  const mapRecord = (rec: unknown) =>
    isObject(rec) && typeof rec.href === "string" ? { ...rec, href: onHref(rec.href) } : rec;
  const next = {
    ...raw,
    ...("fields" in raw ? { fields: mapRecord(raw.fields) } : {}),
    ...(Array.isArray(raw.items) ? { items: raw.items.map(mapRecord) } : {}),
  };
  return JSON.stringify(next);
}

function mapBlocks(blocks: unknown, fn: (node: Json) => Json, onHref?: HrefFn): unknown[] {
  if (!Array.isArray(blocks)) return [];
  return blocks.map((block) => {
    if (!isObject(block)) return block;
    const out: Json = { ...block };
    if ("content" in block) out.content = mapContent(block.content, fn);
    if (onHref && block.type === "component" && isObject(block.props)) {
      out.props = { ...block.props, data: mapComponentData(block.props.data, onHref) };
    }
    if ("children" in block) out.children = mapBlocks(block.children, fn, onHref);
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
  mapBlocks(contentJson, collect, (href) => {
    const id = docIdFromHref(href);
    if (id) seen.add(id);
    return href;
  });
  return [...seen];
}

export function rewriteHubDocLinks(blocks: unknown, hubId: string, ids: ReadonlySet<string>): unknown[] {
  const inHub = (href: string) => {
    const id = docIdFromHref(href);
    return id && ids.has(id) ? hubDocPath(hubId, id) : href;
  };
  return mapBlocks(
    blocks,
    (node) => (node.type === "link" && typeof node.href === "string" ? { ...node, href: inHub(node.href) } : node),
    inHub,
  );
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
