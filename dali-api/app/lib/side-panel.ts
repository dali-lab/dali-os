// The side panel: one item shown beside the routed page, named in the url as
// `?side=<type>:<id>` so a reload, a copied link, and Back all keep it. It is a
// view rendered from data, not a second route, so it works in the browser and
// the desktop app alike.

export const SIDE_PARAM = "side";

export type SidePanel = { type: "doc"; id: string } | { type: "help"; id: string } | { type: "ask"; id: "dali" };

export type RecordSidePanel = { type: string; id: string };

export const ASK_PANEL: SidePanel = { type: "ask", id: "dali" };

const GLOBAL_TYPES = new Set<string>(["doc", "help", "ask"]);

export function isGlobalSidePanel(panel: { type: string } | null | undefined): panel is SidePanel {
  return !!panel && GLOBAL_TYPES.has(panel.type);
}

export function parseSidePanel(value: string | null | undefined): SidePanel | RecordSidePanel | null {
  if (!value) return null;
  const at = value.indexOf(":");
  if (at <= 0) return null;
  const type = value.slice(0, at);
  const id = value.slice(at + 1);
  if (!/^[a-z-]+$/.test(type) || !/^[\w-]+$/.test(id)) return null;
  if (type === "ask") return id === ASK_PANEL.id ? ASK_PANEL : null;
  return { type, id } as SidePanel | RecordSidePanel;
}

export function parseGlobalSidePanel(value: string | null | undefined): SidePanel | null {
  const parsed = parseSidePanel(value);
  return isGlobalSidePanel(parsed) ? parsed : null;
}

export function namedRecordPanel(search: string): RecordSidePanel | null {
  const parsed = parseSidePanel(new URLSearchParams(search).get(SIDE_PARAM));
  return parsed && !isGlobalSidePanel(parsed) ? parsed : null;
}

export function formatSidePanel(panel: RecordSidePanel): string {
  return `${panel.type}:${panel.id}`;
}

/** The page a panel item opens as when promoted to the main view, if it has one. */
export function sidePanelHref(panel: RecordSidePanel): string | null {
  if (panel.type === "doc") return `/documents/${panel.id}`;
  return panel.type === "help" ? `/help/articles/${panel.id}` : null;
}

/** The side panel a url asks to open beside its page, e.g. a palette result. */
export function sidePanelForUrl(url: string): SidePanel | null {
  const m = /^\/documents\/([\w-]+)\/?(?:[?#].*)?$/.exec(url);
  return m ? { type: "doc", id: m[1] } : null;
}

/** The url with the panel named in it, leaving a panel the url already names alone. */
export function withSidePanel(url: string, panel: SidePanel | null): string {
  if (!panel) return url;
  const parsed = new URL(url, "http://shell");
  if (parsed.searchParams.has(SIDE_PARAM)) return url;
  parsed.searchParams.set(SIDE_PARAM, formatSidePanel(panel));
  return parsed.pathname + parsed.search + parsed.hash;
}

/** The kept panel, and the location key it was opened on, if any. */
export type KeptSidePanel = { panel: string; at: string | null };

/**
 * The panel a location shows. A tab switch drops a document panel carried
 * from the previous tab but keeps Ask, which belongs to the window, not a tab.
 */
export function visibleSidePanel(
  location: { pathname: string; search: string; state?: unknown; key?: string },
  kept: KeptSidePanel | null,
): SidePanel | null {
  const state = location.state as { tabSwitch?: boolean; keepPanel?: boolean } | null | undefined;
  const leftTab = state?.tabSwitch === true && state.keepPanel !== true;
  const namedParam = parseSidePanel(new URLSearchParams(location.search).get(SIDE_PARAM));
  if (namedParam && !isGlobalSidePanel(namedParam)) return null;
  const named = isGlobalSidePanel(namedParam) ? namedParam : null;
  const carried = parseGlobalSidePanel(kept?.panel);
  const openedHere = kept?.at != null && kept.at === location.key;
  const panel =
    named && !(leftTab && named.type === "ask")
      ? named
      : carried && (!leftTab || carried.type === "ask" || openedHere)
        ? carried
        : null;
  if (panel?.type === "doc" && sidePanelForUrl(location.pathname)?.id === panel.id) return null;
  if (panel?.type === "help" && location.pathname.replace(/\/$/, "") === sidePanelHref(panel)) return null;
  return panel;
}

/** The url a desktop tab records: its own document panel, never Ask. */
export function tabUrlWithSidePanel(url: string, panel: SidePanel | null): string {
  return withSidePanel(url, panel?.type === "ask" ? null : panel);
}

let replacedRecord: { path: string; param: string } | null = null;

export function rememberReplacedRecord(path: string, param: string | null) {
  replacedRecord = param ? { path, param } : null;
}

export function takeReplacedRecord(path: string): string | null {
  const found = replacedRecord && replacedRecord.path === path ? replacedRecord.param : null;
  replacedRecord = null;
  return found;
}

let kept: KeptSidePanel | null = null;
const keptListeners = new Set<() => void>();

export function getKeptSidePanel(): KeptSidePanel | null {
  return kept;
}

export function getServerKeptSidePanel(): null {
  return null;
}

export function subscribeKeptSidePanel(listener: () => void): () => void {
  keptListeners.add(listener);
  return () => {
    keptListeners.delete(listener);
  };
}

export function setKeptSidePanel(next: SidePanel | null, at?: string) {
  const value = next && formatSidePanel(next);
  if (value === (kept?.panel ?? null) && (at === undefined || at === kept?.at)) return;
  kept = value ? { panel: value, at: at ?? null } : null;
  keptListeners.forEach((l) => l());
}

export type PanelLoad =
  | { kind: "doc"; data: unknown }
  | { kind: "follow"; pageId: string }
  | { kind: "elsewhere"; href: string }
  | { kind: "missing" };

/**
 * Classify what the document route's loader returned for a panel. A redirect
 * to another document is followed (a notebook opening on its latest note); a
 * redirect anywhere else (a folder, a whiteboard, a login) can't show in the
 * panel, so it offers a link instead.
 */
export function resolvePanelLoad(result: unknown, pageId: string): PanelLoad {
  if (result instanceof Response) {
    const location = result.headers.get("Location");
    if (result.status >= 300 && result.status < 400 && location) {
      const doc = /^\/documents\/([\w-]+)(?:[?#]|$)/.exec(location);
      return doc ? { kind: "follow", pageId: doc[1] } : { kind: "elsewhere", href: location };
    }
    return { kind: "missing" };
  }
  if (result && typeof result === "object" && "emptyNotebook" in result) {
    return { kind: "elsewhere", href: `/documents/${pageId}` };
  }
  if (result && typeof result === "object" && "pageId" in result) return { kind: "doc", data: result };
  return { kind: "missing" };
}
