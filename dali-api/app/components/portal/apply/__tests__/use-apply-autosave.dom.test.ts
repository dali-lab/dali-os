// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import {
  SAVE_CLOSED_MESSAGE,
  SAVE_FAILED_MESSAGE,
  SAVE_SIGNED_OUT_MESSAGE,
  saveFailureMessage,
  useApplyAutosave,
} from "~/components/portal/apply/use-apply-autosave";
import { renderHook } from "~/components/drive/__tests__/render-hook";

type Props = { answer: string | null };
const fetchMock = vi.fn();

function mount(initial: Props) {
  return renderHook(
    ({ answer }: Props) =>
      useApplyAutosave({
        url: "/portal/apply",
        buildBody: () => (answer === null ? null : new URLSearchParams({ answer })),
      }),
    { initialProps: initial },
  );
}

const sentAnswers = () => fetchMock.mock.calls.map((c) => (c[1].body as URLSearchParams).get("answer"));
const flush = () => act(async () => { await vi.runAllTimersAsync(); });

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200, redirected: false });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useApplyAutosave", () => {
  it("saves the latest answers, including the last keystroke", async () => {
    const hook = mount({ answer: "a" });
    act(() => hook.result.current.schedule());
    hook.rerender({ answer: "ab" });
    act(() => hook.result.current.schedule());
    hook.rerender({ answer: "abc" });
    await flush();
    expect(sentAnswers()).toEqual(["abc"]);
    expect(hook.result.current.status).toBe("saved");
    hook.unmount();
  });

  it("shows a failed save instead of reporting it saved", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 409, redirected: false });
    const hook = mount({ answer: "a" });
    act(() => hook.result.current.schedule());
    await flush();
    expect(hook.result.current.status).toBe("error");
    expect(hook.result.current.error).toBe(SAVE_CLOSED_MESSAGE);
    hook.unmount();
  });

  it("treats a network failure as a failed save, not an unhandled rejection", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    const hook = mount({ answer: "a" });
    await act(async () => { await hook.result.current.saveNow(); });
    expect(hook.result.current.status).toBe("error");
    expect(hook.result.current.error).toBe(SAVE_FAILED_MESSAGE);
    fetchMock.mockResolvedValue({ ok: true, status: 200, redirected: false });
    await act(async () => { await hook.result.current.saveNow(); });
    expect(hook.result.current.status).toBe("saved");
    expect(hook.result.current.error).toBeNull();
    hook.unmount();
  });

  it("flushes a pending save when the form unmounts", () => {
    const hook = mount({ answer: "a" });
    act(() => hook.result.current.schedule());
    hook.rerender({ answer: "typed then left" });
    hook.unmount();
    expect(sentAnswers()).toEqual(["typed then left"]);
    expect(fetchMock.mock.calls[0][1].keepalive).toBe(true);
  });

  it("flushes a pending save when the page unloads", () => {
    const hook = mount({ answer: "a" });
    act(() => hook.result.current.schedule());
    window.dispatchEvent(new Event("beforeunload"));
    expect(sentAnswers()).toEqual(["a"]);
    hook.unmount();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends nothing on unmount when no save is pending", () => {
    const hook = mount({ answer: "a" });
    hook.unmount();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("applies an override to a save made right away", async () => {
    const hook = mount({ answer: "a" });
    await act(async () => { await hook.result.current.saveNow((body) => body.set("answer", "override")); });
    expect(sentAnswers()).toEqual(["override"]);
    hook.unmount();
  });

  it("runs saves one after another so an older one can't land last", async () => {
    let release!: () => void;
    fetchMock.mockImplementationOnce(() => new Promise((r) => { release = () => r({ ok: true, status: 200, redirected: false }); }));
    const hook = mount({ answer: "first" });
    act(() => { void hook.result.current.saveNow(); });
    hook.rerender({ answer: "second" });
    act(() => { void hook.result.current.saveNow(); });
    await act(async () => { await Promise.resolve(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { release(); await vi.runAllTimersAsync(); });
    expect(sentAnswers()).toEqual(["first", "second"]);
    hook.unmount();
  });

  it("does nothing before there is a draft to save", async () => {
    const hook = mount({ answer: null });
    await act(async () => { await hook.result.current.saveNow(); });
    expect(fetchMock).not.toHaveBeenCalled();
    hook.unmount();
  });
});

describe("saveFailureMessage", () => {
  it("maps each response to what the applicant can do about it", () => {
    expect(saveFailureMessage({ ok: true, status: 200, redirected: false })).toBeNull();
    expect(saveFailureMessage({ ok: true, status: 200, redirected: true })).toBe(SAVE_SIGNED_OUT_MESSAGE);
    expect(saveFailureMessage({ ok: false, status: 401, redirected: false })).toBe(SAVE_SIGNED_OUT_MESSAGE);
    expect(saveFailureMessage({ ok: false, status: 409, redirected: false })).toBe(SAVE_CLOSED_MESSAGE);
    expect(saveFailureMessage({ ok: false, status: 500, redirected: false })).toBe(SAVE_FAILED_MESSAGE);
  });
});
