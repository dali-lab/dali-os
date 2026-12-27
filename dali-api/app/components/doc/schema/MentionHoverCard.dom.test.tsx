// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MentionHoverCard } from "./MentionHoverCard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function hover(userId: string, name: string) {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ member: { id: userId, name, handle: null, photoUrl: null } }) })),
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(createElement(MentionHoverCard, { userId, label: "someone", children: "@someone" }));
  });
  const chip = container.firstElementChild as HTMLElement;
  await act(async () => {
    chip.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    chip.dispatchEvent(new Event("mouseenter"));
    await vi.advanceTimersByTimeAsync(300);
  });
  return container.querySelector('[role="tooltip"]');
}

describe("MentionHoverCard initials", () => {
  it("shows first and last initials of the member's name", async () => {
    const card = await hover("u-initials-1", "Ada Lovelace");
    expect(card?.textContent).toContain("AL");
  });

  it("shows a dot when the member has no name", async () => {
    const card = await hover("u-initials-2", "  ");
    expect(card?.querySelector("span")?.textContent).toBe("·");
  });
});

describe("MentionHoverCard when the person can't be loaded", () => {
  const over = async () => {
    const chip = container.firstElementChild as HTMLElement;
    await act(async () => {
      chip.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      await vi.advanceTimersByTimeAsync(300);
    });
    return container.querySelector('[role="tooltip"]')!;
  };
  const out = () => act(async () => void container.firstElementChild!.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
  const mount = (userId: string, fetchMock: () => Promise<unknown>) => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchMock);
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    act(() => root.render(createElement(MentionHoverCard, { userId, label: "Ada L", children: "@Ada L" })));
  };

  it("shows the mention's own name for someone who is gone, and asks once", async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 404 }));
    mount("u-gone", fetchMock);
    const card = await over();
    expect(card.textContent).toContain("Ada L");
    expect(card.querySelector("[class*=skeleton], .animate-pulse, [aria-busy]")).toBeNull();
    await out();
    await over();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("tries again on the next hover after a lost connection", async () => {
    const fetchMock = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValue({ ok: true, json: async () => ({ member: { id: "u-blip", name: "Ada Lovelace", handle: null, photoUrl: null } }) });
    mount("u-blip", fetchMock);
    expect((await over()).textContent).toContain("Ada L");
    await out();
    expect((await over()).textContent).toContain("Ada Lovelace");
  });
});
