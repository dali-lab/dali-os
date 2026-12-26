// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import * as Y from "yjs";
import { renderDom } from "~/test-utils/render";

const providers: FakeProvider[] = [];
class FakeProvider {
  document: Y.Doc;
  private handlers = new Map<string, () => void>();
  constructor(opts: { document: Y.Doc }) {
    this.document = opts.document;
    providers.push(this);
  }
  on(event: string, fn: () => void) {
    this.handlers.set(event, fn);
  }
  off(event: string) {
    this.handlers.delete(event);
  }
  emit(event: string) {
    this.handlers.get(event)?.();
  }
  destroy() {}
}
vi.mock("@hocuspocus/provider", () => ({ HocuspocusProvider: FakeProvider }));
vi.mock("../util", () => ({ getCollabUrl: () => "ws://test" }));

const { useSharedArray, useSharedMap } = await import("../useSharedCollection");
const { useSharedString } = await import("../useSharedString");

beforeEach(() => void (providers.length = 0));
const sync = () => act(() => providers.at(-1)!.emit("synced"));

const hooks: [string, (doc: string, token: string | null) => { synced: boolean }][] = [
  ["useSharedArray", (doc, token) => useSharedArray(doc, token)],
  ["useSharedMap", (doc, token) => useSharedMap(doc, token)],
  ["useSharedString", (doc, token) => useSharedString(doc, token, "")],
];

it.each(hooks)("%s is not synced again until the reopened room has loaded", (_name, useHook) => {
  let synced = false;
  function Probe({ token }: { token: string | null }) {
    synced = useHook("room:1", token).synced;
    return null;
  }
  const { rerender } = renderDom(<Probe token="t" />);
  sync();
  expect(synced).toBe(true);
  rerender(<Probe token={null} />);
  expect(synced).toBe(false);
  rerender(<Probe token="t" />);
  expect(synced).toBe(false);
  sync();
  expect(synced).toBe(true);
});

it("useSharedString drops the last room's value when it opens an empty one", () => {
  let value = "";
  function Probe({ doc, token }: { doc: string; token: string }) {
    value = useSharedString(doc, token, "").value;
    return null;
  }
  const { rerender } = renderDom(<Probe doc="interview:1" token="t" />);
  providers.at(-1)!.document.getMap("shared").set("value", "Hire");
  sync();
  expect(value).toBe("Hire");
  rerender(<Probe doc="interview:1" token="t2" />);
  expect(value).toBe("Hire");
  rerender(<Probe doc="interview:2" token="t2" />);
  sync();
  expect(value).toBe("");
});
