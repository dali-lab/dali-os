// @vitest-environment jsdom
// Excalidraw is a stand-in that keeps its scene while mounted and calls onChange after every update, as 0.18.1 does.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, useNavigate, type NavigateFunction } from "react-router";
import * as Y from "yjs";

const h = vi.hoisted(() => ({ rooms: new Map<string, unknown>(), live: new Map<string, unknown>() }));
vi.mock("@excalidraw/excalidraw/index.css", () => ({}));
vi.mock("~/components/whiteboard/whiteboard.css", () => ({}));
type El = { id: string; version: number };
vi.mock("@excalidraw/excalidraw", () => {
  const Passthrough = ({ children }: { children?: ReactNode }) => createElement("div", null, children);
  const MainMenu = Object.assign(Passthrough.bind(null), { Item: Passthrough, Separator: () => null, DefaultItems: { SaveAsImage: () => null, ChangeCanvasBackground: () => null, Help: () => null } });
  const WelcomeScreen = Object.assign(Passthrough.bind(null), { Center: Object.assign(Passthrough.bind(null), { Heading: Passthrough }) });
  function Excalidraw(props: { excalidrawAPI: (a: unknown) => void; onChange: (e: El[], s: object, f: object) => void; children?: ReactNode }) {
    const scene = useRef<El[]>([]);
    const [, bump] = useState(0);
    const latest = useRef(props);
    latest.current = props;
    useState(() => {
      const api = {
        getSceneElementsIncludingDeleted: () => scene.current,
        getAppState: () => ({}),
        addFiles: () => {},
        updateScene: (d: { elements?: El[] }) => { if (d.elements) scene.current = d.elements; bump((n) => n + 1); },
      };
      queueMicrotask(() => latest.current.excalidrawAPI(api));
      return api;
    });
    useEffect(() => { latest.current.onChange(scene.current, { selectedElementIds: {} }, {}); });
    return createElement("div", null, createElement("i", { "data-testid": "canvas" }, scene.current.map((e) => e.id).join(",")), props.children);
  }
  return {
    Excalidraw, MainMenu, WelcomeScreen, Footer: Passthrough, FONT_FAMILY: { Nunito: 1 }, CaptureUpdateAction: { IMMEDIATELY: "i", NEVER: "n" },
    reconcileElements: (local: El[], remote: El[]) => {
      const by = new Map(local.map((e) => [e.id, e]));
      for (const r of remote) { const l = by.get(r.id); if (!l || l.version <= r.version) by.set(r.id, r); }
      return [...by.values()];
    },
  };
});
vi.mock("~/components/doc/collab-doc", () => ({
  nameToHexColor: () => "#000",
  // Like the real one: a room's doc starts empty and its content arrives from the server a moment later.
  acquireCollabDoc: (room: string) => {
    const server = h.rooms.get(room) as Y.Doc;
    const live = (h.live.get(room) as Y.Doc | undefined) ?? new Y.Doc();
    if (!h.live.has(room)) {
      h.live.set(room, live);
      live.on("update", (u: Uint8Array, origin: unknown) => { if (origin !== "server") Y.applyUpdate(server, u, "client"); });
      setTimeout(() => Y.applyUpdate(live, Y.encodeStateAsUpdate(server), "server"), 15);
    }
    return { ydoc: live, provider: { awareness: { clientID: 1, getStates: () => new Map(), setLocalStateField: () => {}, on: () => {}, off: () => {} } } };
  },
  releaseCollabDoc: vi.fn(),
}));
vi.mock("~/components/whiteboard/upload", () => ({ uploadWhiteboardImage: vi.fn() }));
vi.mock("~/components/whiteboard/MermaidDialog", () => ({ MermaidDialog: () => null }));
vi.mock("~/components/sharing/ShareDialog", () => ({ ShareDialog: () => null }));

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({}));
vi.mock("~/lib/pageAccess.server", () => ({ PAGE_ACCESS_SELECT: {} }));
vi.mock("~/lib/collab-token.server", () => ({}));
vi.mock("~/lib/presence-user.server", () => ({}));
vi.mock("~/lib/user-pages.server", () => ({}));
vi.mock("~/lib/page-share-access.server", () => ({}));
vi.mock("~/drive/lib/drive-page-trail.server", () => ({}));

const { default: WhiteboardPage } = await import("../whiteboard.$pageId");
const { PageBarSlotProvider } = await import("~/components/shell/page-bar-slot");
const { DialogProvider } = await import("~/components/ui/dialog");
const { ToastProvider } = await import("~/components/ui/toast");
const { whiteboardRoomName } = await import("~/collab/roomName");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));

let container: HTMLDivElement; let root: Root; let go: NavigateFunction;
const board = (id: string, els: El[]) => {
  const doc = new Y.Doc();
  for (const e of els) doc.getMap("elements").set(e.id, e);
  h.rooms.set(whiteboardRoomName(id), doc);
  return doc;
};
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
beforeEach(() => { h.rooms.clear(); h.live.clear(); });
afterEach(() => { act(() => root.unmount()); container.remove(); });

it("opening another whiteboard from a whiteboard leaves that board as it was", async () => {
  const a = board("boardA", [{ id: "a-plan", version: 3 }]);
  const b = board("boardB", [{ id: "b-shape", version: 1 }]);
  const empty = board("boardC", []);
  const loader = ({ params }: { params: { pageId?: string } }) => ({
    pageId: params.pageId!, title: params.pageId!, iconEmoji: null, canEdit: true, collabToken: "t", userName: "Ada", currentUserId: "u1",
    photoUrl: null, canManageAccess: false, workspaceType: "Lab", workspaceId: null, meeting: null,
  });
  function Page() {
    go = useNavigate();
    return createElement(WhiteboardPage);
  }
  const Stub = createRoutesStub([{ path: "/whiteboard/:pageId", Component: Page, loader }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(PageBarSlotProvider, { children: createElement(Stub, { initialEntries: ["/whiteboard/boardA"] }) }))));
  });
  const canvas = () => container.querySelector("[data-testid=canvas]")?.textContent;
  await vi.waitFor(async () => {
    await settle();
    expect(canvas()).toBe("a-plan");
  }, 10_000);
  await act(async () => { await go("/whiteboard/boardB"); });
  await settle();
  expect(canvas()).toBe("b-shape");
  await act(async () => { await go("/whiteboard/boardC"); });
  await settle();
  const shapes = (doc: Y.Doc) => [...doc.getMap("elements").keys()];
  expect({ A: shapes(a), B: shapes(b), C: shapes(empty) }).toEqual({ A: ["a-plan"], B: ["b-shape"], C: [] });
}, 20_000);
