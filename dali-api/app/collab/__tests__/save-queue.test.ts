import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hocuspocus } from "@hocuspocus/server";
import { createSaveQueue } from "../save-queue";

const RETRIES = [2_000, 5_000];
const unhandled = vi.fn();

function open(store: (text: string) => void) {
  const hp = new Hocuspocus({
    quiet: true,
    debounce: 2_000,
    async onStoreDocument({ document }) {
      store(document.getText("t").toString());
    },
  });
  hp.debouncer = createSaveQueue(RETRIES);
  return hp;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  unhandled.mockClear();
  process.on("unhandledRejection", unhandled);
});
afterEach(async () => {
  vi.useRealTimers();
  await new Promise((r) => setTimeout(r, 5));
  process.off("unhandledRejection", unhandled);
  vi.restoreAllMocks();
  expect(unhandled).not.toHaveBeenCalled();
});

const down = () => {
  throw new Error("db down");
};
const client = { context: {} } as never;

async function typed(hp: Hocuspocus, text: string) {
  const doc = await hp.createDocument("doc:p1:body", {}, "s", { isAuthenticated: true, readOnly: false }, {});
  doc.transact(() => doc.getText("t").insert(doc.getText("t").length, text), client);
  return doc;
}

describe("a client's edit whose save fails", () => {
  it("is logged, stays in memory with nobody connected, and is saved by the retry", async () => {
    const store = vi.fn().mockImplementationOnce(down);
    const hp = open(store);
    const doc = await typed(hp, "hello");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(store).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("doc:p1:body"), expect.any(Error));
    await hp.unloadDocument(doc);
    expect(hp.documents.has("doc:p1:body")).toBe(true);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(store.mock.calls).toEqual([["hello"], ["hello"]]);
    await vi.advanceTimersByTimeAsync(10);
    expect(hp.documents.has("doc:p1:body")).toBe(false);
  });

  it("saves the newest text when more is typed before the retry, and only once", async () => {
    const store = vi.fn().mockImplementationOnce(down);
    const hp = open(store);
    await typed(hp, "one");
    await vi.advanceTimersByTimeAsync(3_000);
    await typed(hp, " two");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(store.mock.calls).toEqual([["one"], ["one two"]]);
  });

  it("stops retrying a save that never works, and starts again with the next edit", async () => {
    const store = vi.fn(down);
    const hp = open(store);
    const { release } = await holdOpen(hp);
    await typed(hp, "one");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store).toHaveBeenCalledTimes(1 + RETRIES.length);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("giving up"), expect.any(Error));

    store.mockImplementation(() => undefined as never);
    await typed(hp, " two");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(store).toHaveBeenLastCalledWith("one two");
    release();
  });

  it("is saved at once when the last person leaves, and retried if that fails", async () => {
    const store = vi.fn().mockImplementationOnce(down);
    const hp = open(store);
    await typed(hp, "bye");
    await hp.debouncer.executeNow("onStoreDocument-doc:p1:body");
    expect(store).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(store).toHaveBeenCalledTimes(2);
  });

  it("does not wait past the longest delay while someone keeps typing", async () => {
    const store = vi.fn();
    const hp = open(store);
    for (let i = 0; i < 11; i++) {
      await typed(hp, "x");
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(store).toHaveBeenCalledTimes(1);
  });
});

describe("a server-side edit whose save fails", () => {
  it("tells the caller, and later saves still go through", async () => {
    const store = vi.fn().mockImplementationOnce(down);
    const hp = open(store);
    const conn = await hp.openDirectConnection("doc:p1:body");
    await expect(conn.transact((d) => d.getText("t").insert(0, "a"))).rejects.toThrow("db down");
    await expect(conn.transact((d) => d.getText("t").insert(1, "b"))).resolves.toBeUndefined();
    expect(store).toHaveBeenLastCalledWith("ab");
    await conn.disconnect();
    expect(hp.documents.has("doc:p1:body")).toBe(false);
  });
});

async function holdOpen(hp: Hocuspocus) {
  const doc = await hp.createDocument("doc:p1:body", {}, "s", { isAuthenticated: true, readOnly: false }, {});
  doc.addDirectConnection();
  return { release: () => doc.removeDirectConnection() };
}
