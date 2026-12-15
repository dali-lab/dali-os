// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() });
const confirm = vi.fn();
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }) }));

import { LevelUpAction, useLevelUpTable, type LevelUpRow } from "../LevelUpActions";

let root: Root;
let container: HTMLDivElement;
const target = { domainId: "d1", domainName: "Product", targetLevel: "P3", alreadyPromoted: false } as const;
const row = (over: Partial<LevelUpRow> = {}): LevelUpRow => ({
  submissionId: "s1",
  userId: "u1",
  name: "Grace Hopper",
  targetPromotion: target,
  ...over,
});

async function mount(r: LevelUpRow, canDismiss: boolean) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const router = createMemoryRouter([{ path: "/", loader: () => null, element: createElement(LevelUpAction, { row: r, canDismiss, onLevelUp: vi.fn() }) }]);
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
  });
  return container;
}
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLButtonElement | undefined;

beforeEach(() => {
  confirm.mockResolvedValue(true);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("LevelUpAction", () => {
  it("keeps just Level Up on the old page", async () => {
    await mount(row(), false);
    expect(button("Level Up → P3")).toBeTruthy();
    expect(button("Dismiss")).toBeUndefined();
  });

  it("adds Dismiss on Term forms and confirms with the domain and level, saying the member isn't told", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    confirm.mockImplementation(async (opts: { onConfirm: () => Promise<string | void> }) => {
      await opts.onConfirm();
      return true;
    });
    await mount(row(), true);
    await act(async () => button("Dismiss")!.click());
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Dismiss Grace Hopper's request?",
        description: "Product, to level P3. It leaves Needs Core and stays in the list as Dismissed. Grace Hopper isn't notified.",
      }),
    );
    const body = fetchMock.mock.calls[0][1].body as FormData;
    expect([body.get("intent"), body.get("submissionId")]).toEqual(["dismiss", "s1"]);
    expect(toast.success).toHaveBeenCalledWith("Dismissed Grace Hopper's request.");
  });

  it("does nothing when Core backs out", async () => {
    confirm.mockResolvedValue(false);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await mount(row(), true);
    await act(async () => button("Dismiss")!.click());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows a dismissed request as Dismissed, with no buttons", async () => {
    const el = await mount(row({ dismissed: true }), true);
    expect(el.textContent).toBe("Dismissed");
  });

  it("shows a promoted request as Promoted", async () => {
    const el = await mount(row({ targetPromotion: { ...target, alreadyPromoted: true } as never }), true);
    expect(el.textContent).toContain("Promoted");
    expect(button("Dismiss")).toBeUndefined();
  });

  it("hints at mapping columns when there is no resolved target", async () => {
    const el = await mount(row({ targetPromotion: null }), true);
    expect(el.textContent).toBe("Map columns");
    expect(button("Dismiss")).toBeUndefined();
  });

  describe("useLevelUpTable", () => {
    function Probe() {
      const { tableProps } = useLevelUpTable(true, false);
      return <div>{tableProps!.trailing[0].cell({ submissionId: "s1", userId: "u1", name: "Grace Hopper", targetPromotion: target })}</div>;
    }
    async function mountProbe() {
      container = document.createElement("div");
      document.body.appendChild(container);
      root = createRoot(container);
      const router = createMemoryRouter([{ path: "/", loader: () => null, element: createElement(Probe) }]);
      await act(async () => {
        root.render(createElement(RouterProvider, { router }));
      });
    }

    it("confirms with a question and posts the promotion only through onConfirm", async () => {
      const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true }));
      vi.stubGlobal("fetch", fetchMock);
      confirm.mockImplementation(async (opts: { onConfirm: () => Promise<string | void> }) => {
        expect(fetchMock).not.toHaveBeenCalled();
        expect(await opts.onConfirm()).toBeUndefined();
        return true;
      });
      await mountProbe();
      await act(async () => button("Level Up → P3")!.click());
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Level up Grace Hopper to P3?", description: "Grace Hopper moves to P3 in Product.", confirmLabel: "Level up" }),
      );
      const body = fetchMock.mock.calls[0][1].body as FormData;
      expect([body.get("intent"), body.get("userId"), body.get("domainId"), body.get("targetLevel")]).toEqual(["level-up-member", "u1", "d1", "P3"]);
    });

    it("hands the server's error back so the dialog shows it inline", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "Forbidden" }, { status: 403 })));
      let message: string | void = undefined;
      confirm.mockImplementation(async (opts: { onConfirm: () => Promise<string | void> }) => {
        message = await opts.onConfirm();
        return false;
      });
      await mountProbe();
      await act(async () => button("Level Up → P3")!.click());
      expect(message).toBe("Forbidden");
    });

    it("does not post when Core backs out", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      confirm.mockResolvedValue(false);
      await mountProbe();
      await act(async () => button("Level Up → P3")!.click());
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
