// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  fetcher: { state: "idle", data: undefined as unknown, submit: vi.fn() },
  ide: {} as Record<string, never>,
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock("react-router", () => ({ useFetcher: () => h.fetcher }));
vi.mock("~/components/ui/toast", () => ({ useToast: () => h.toast }));
vi.mock("../LabIDE", () => ({
  LabIDE: (props: Record<string, never>) => {
    h.ide = props;
    return null;
  },
}));

const { LearnerCodeLab } = await import("../LearnerCodeLab");
type Ide = import("../LabIDE").LabIDEProps;
const ide = () => h.ide as unknown as Ide;

const lab = { title: "Lab", intro: "", files: { "index.html": "start" }, steps: [] };
const onExit = vi.fn();
let root: Root;
const render = (saved: { id: string; files: Record<string, string> } | null) =>
  act(async () =>
    root.render(
      <LearnerCodeLab moduleId="m1" saved={saved} lab={lab} title="T" isCompleted={false} onComplete={vi.fn()} onExit={onExit} exitLabel="Lesson" />,
    ),
  );
const edit = (text: string) => act(async () => ide().onFilesChange!({ "index.html": text }));
const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
const sent = () => h.fetcher.submit.mock.calls.map(([body]) => JSON.parse(body.files)["index.html"]);

beforeEach(() => {
  vi.useFakeTimers();
  h.fetcher = { state: "idle", data: undefined, submit: vi.fn() };
  h.toast.error.mockReset();
  onExit.mockReset();
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

it("saves the starter files on first open to get a link", async () => {
  await render(null);
  expect(ide().site).toEqual({ url: null, status: "saving" });
  await wait(0);
  expect(h.fetcher.submit).toHaveBeenCalledWith(
    { intent: "lab-files-save", moduleId: "m1", files: '{"index.html":"start"}' },
    { method: "post" },
  );
  h.fetcher.data = { ok: true, siteId: "s1" };
  await render(null);
  expect(ide().site).toEqual({ url: `${window.location.origin}/lab-site/s1/`, status: "saved" });
});

it("opens with the saved files and doesn't save them again", async () => {
  await render({ id: "s1", files: { "index.html": "mine" } });
  await wait(5000);
  expect(ide().savedFiles).toEqual({ "index.html": "mine" });
  expect(ide().site!.status).toBe("saved");
  expect(h.fetcher.submit).not.toHaveBeenCalled();
});

it("saves once typing pauses", async () => {
  await render({ id: "s1", files: { "index.html": "a" } });
  await edit("ab");
  await wait(500);
  await edit("abc");
  await wait(799);
  expect(sent()).toEqual([]);
  await wait(1);
  expect(sent()).toEqual(["abc"]);
});

it("waits for a save in flight before sending the next one", async () => {
  await render({ id: "s1", files: { "index.html": "a" } });
  h.fetcher.state = "submitting";
  await edit("b");
  await wait(5000);
  expect(sent()).toEqual([]);
  h.fetcher.state = "idle";
  await render({ id: "s1", files: { "index.html": "a" } });
  await wait(800);
  expect(sent()).toEqual(["b"]);
});

it("saves the last edit when leaving", async () => {
  await render({ id: "s1", files: { "index.html": "a" } });
  await edit("b");
  await act(async () => ide().onExit());
  expect(sent()).toEqual(["b"]);
  expect(onExit).toHaveBeenCalled();
});

it("says so when a save fails, without retrying forever", async () => {
  h.fetcher.data = { ok: false, error: "Too big" };
  await render({ id: "s1", files: { "index.html": "a" } });
  expect(h.toast.error).toHaveBeenCalledWith("Too big");
  expect(ide().site!.status).toBe("failed");
  await wait(5000);
  expect(h.fetcher.submit).not.toHaveBeenCalled();
});

it("keeps the lab open while offline and saves the latest edits once it can", async () => {
  const saved = { id: "s1", files: { "index.html": "a" } };
  await render(saved);
  await edit("b");
  await wait(800);
  h.fetcher.data = { ok: false, offline: true };
  await render(saved);
  expect(ide().site!.status).toBe("offline");
  expect(h.toast.error).not.toHaveBeenCalled();
  await wait(5000);
  expect(sent()).toEqual(["b", "b"]);
});

it("tries a failed save again when leaving", async () => {
  h.fetcher.data = { ok: false, error: "Nope" };
  await render({ id: "s1", files: { "index.html": "a" } });
  await act(async () => ide().onExit());
  expect(sent()).toEqual(["a"]);
});
