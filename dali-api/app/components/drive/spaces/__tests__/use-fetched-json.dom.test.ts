// @vitest-environment jsdom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { renderHook } from "../../__tests__/render-hook";
import { useVersionedJson } from "../use-fetched-json";

afterEach(() => vi.unstubAllGlobals());

it("keeps the old answer up while a new version loads, and when that load fails", async () => {
  const answers: Array<(r: Response) => void> = [];
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => answers.push(resolve))));
  const answer = (r: Response) =>
    act(async () => {
      answers.at(-1)!(r);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  const hook = renderHook(({ version }: { version: number }) => useVersionedJson<number>("/x", version), { initialProps: { version: 0 } });
  expect(hook.result.current).toEqual({ fetched: { status: "loading" }, refreshing: true });
  await answer(new Response("1"));
  expect(hook.result.current).toEqual({ fetched: { status: "ready", data: 1 }, refreshing: false });
  hook.rerender({ version: 1 });
  expect(hook.result.current).toEqual({ fetched: { status: "ready", data: 1 }, refreshing: true });
  await answer(new Response("2"));
  expect(hook.result.current.fetched).toEqual({ status: "ready", data: 2 });
  hook.rerender({ version: 2 });
  await answer(new Response("", { status: 500 }));
  expect(hook.result.current).toEqual({ fetched: { status: "ready", data: 2 }, refreshing: false });
  hook.unmount();
});
