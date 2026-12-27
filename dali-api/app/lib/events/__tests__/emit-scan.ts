export type EmitSite = { type: string | null; index: number };

const CALL = /(?<![.\w$])(emit|emitMany)\s*(?:<[^>()]*>)?\s*\(/g;

function skipString(src: string, start: number): number {
  const quote = src[start]!;
  let i = start + 1;
  while (i < src.length && src[i] !== quote) i += src[i] === "\\" ? 2 : 1;
  return i + 1;
}

function callEnd(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; ) {
    const c = src[i]!;
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(src, i);
      continue;
    }
    if (c === "(" || c === "{" || c === "[") depth++;
    if (c === ")" || c === "}" || c === "]") depth--;
    i++;
    if (depth === 0) return i;
  }
  return src.length;
}

function eventObjects(body: string): (string | null)[] {
  const found: (string | null)[] = [];
  const frames: { depth: number; hasEntityId: boolean; type: string | null | undefined }[] = [];
  let depth = 0;
  let prev = "";
  for (let i = 0; i < body.length; ) {
    const c = body[i]!;
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(body, i);
      prev = c;
      continue;
    }
    if (c === "{") {
      depth++;
      frames.push({ depth, hasEntityId: false, type: undefined });
    } else if (c === "}") {
      const frame = frames.pop();
      depth--;
      if (frame?.hasEntityId) found.push(frame.type ?? null);
    } else if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else {
      const top = frames.at(-1);
      if (top && top.depth === depth && (prev === "{" || prev === ",") && /[A-Za-z_$]/.test(c)) {
        const rest = body.slice(i);
        if (/^entityId\b/.test(rest)) top.hasEntityId = true;
        const typed = rest.match(/^type\s*:\s*(?:"([^"]+)"|'([^']+)'|`([^`$]+)`)/);
        if (typed) top.type = typed[1] ?? typed[2] ?? typed[3] ?? null;
        else if (/^type\b/.test(rest)) top.type = null;
      }
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return found;
}

export function scanEmitSites(src: string): EmitSite[] {
  const sites: EmitSite[] = [];
  for (const match of src.matchAll(CALL)) {
    const open = match.index! + match[0].length - 1;
    const body = src.slice(open, callEnd(src, open));
    const types = eventObjects(body);
    if (types.length === 0) sites.push({ type: null, index: match.index! });
    for (const type of types) sites.push({ type, index: match.index! });
  }
  return sites;
}
