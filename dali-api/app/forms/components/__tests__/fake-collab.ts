import * as Y from "yjs";

/** In-memory stand-in for the collab server: one document a room, synced both ways. */
const rooms = new Map<string, Y.Doc>();
const waiting: Array<() => void> = [];
let holding = false;

const serverDoc = (name: string) => {
  const doc = rooms.get(name) ?? new Y.Doc();
  rooms.set(name, doc);
  return doc;
};

export function fillRoom(name: string, items: object[]) {
  const doc = serverDoc(name);
  doc.transact(() => {
    const list = doc.getArray<Y.Map<unknown>>("items");
    list.delete(0, list.length);
    list.push(items.map((item) => new Y.Map(Object.entries(item))));
  });
}

export const readRoom = (name: string) =>
  serverDoc(name)
    .getArray<Y.Map<unknown>>("items")
    .map((m) => Object.fromEntries(m.entries()));

export function holdSync() {
  holding = true;
}

export function releaseSync() {
  holding = false;
  waiting.splice(0).forEach((sync) => sync());
}

export function resetRooms() {
  rooms.clear();
  waiting.length = 0;
  holding = false;
}

export class HocuspocusProvider {
  private handlers = new Map<string, Set<() => void>>();
  private doc: Y.Doc;
  private server: Y.Doc;
  private alive = true;
  private toServer = (update: Uint8Array, origin: unknown) => {
    if (origin !== this) Y.applyUpdate(this.server, update, this);
  };
  private toClient = (update: Uint8Array, origin: unknown) => {
    if (origin !== this) Y.applyUpdate(this.doc, update, this);
  };

  constructor(options: { name: string; document: Y.Doc }) {
    this.doc = options.document;
    this.server = serverDoc(options.name);
    setTimeout(() => (holding ? waiting.push(() => this.sync()) : this.sync()), 5);
  }

  private sync() {
    if (!this.alive) return;
    Y.applyUpdate(this.doc, Y.encodeStateAsUpdate(this.server), this);
    Y.applyUpdate(this.server, Y.encodeStateAsUpdate(this.doc), this);
    this.doc.on("update", this.toServer);
    this.server.on("update", this.toClient);
    this.handlers.get("synced")?.forEach((handler) => handler());
  }

  on(event: string, handler: () => void) {
    this.handlers.set(event, (this.handlers.get(event) ?? new Set()).add(handler));
  }

  off(event: string, handler: () => void) {
    this.handlers.get(event)?.delete(handler);
  }

  destroy() {
    this.alive = false;
    this.doc.off("update", this.toServer);
    this.server.off("update", this.toClient);
  }
}
