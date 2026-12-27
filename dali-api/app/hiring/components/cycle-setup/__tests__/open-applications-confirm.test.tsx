import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { openApplicationsConfirm } from "~/hiring/components/cycle-setup/open-applications-confirm";

vi.setSystemTime(new Date("2026-05-01T16:00:00Z"));

const build = (over: { closeDate?: Date | null; onOpened?: () => void } = {}) =>
  openApplicationsConfirm({ cycleId: "c1", closeDate: null, onOpened: vi.fn(), ...over });
const html = (opts: ReturnType<typeof build>) => renderToStaticMarkup(<>{opts.description}</>);

afterEach(() => vi.unstubAllGlobals());

describe("openApplicationsConfirm", () => {
  it("asks a question with a destructive tone and a verb label", () => {
    const opts = build();
    expect(opts.title).toBe("Open applications for this cycle?");
    expect(opts.tone).toBe("destructive");
    expect(opts.confirmLabel).toBe("Open");
  });

  it("says it can't be undone and that challenges lock", () => {
    const text = html(build());
    expect(text).toContain("This can&#x27;t be undone.");
    expect(text).toMatch(/general challenge and per-domain challenges will no longer be editable/);
    expect(text).not.toContain("Applications close:");
  });

  it("shows the close date in Eastern Time when there is one", () => {
    const text = html(build({ closeDate: new Date("2026-05-15T23:59:59Z") }));
    expect(text).toContain("Applications close:");
    expect(text).toContain("Fri, May 15, 7:59 PM");
    expect(text).toMatch(/ ET/);
  });

  it("posts the status change and reports success", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    const onOpened = vi.fn();
    expect(await build({ onOpened }).onConfirm!()).toBeUndefined();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/hiring/cycles/c1/status");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ newStatus: "Open" });
    expect(onOpened).toHaveBeenCalledTimes(1);
  });

  it("returns the server's error without reporting success", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "Not ready" }, { status: 409 })));
    const onOpened = vi.fn();
    expect(await build({ onOpened }).onConfirm!()).toBe("Not ready");
    expect(onOpened).not.toHaveBeenCalled();
  });

  it("falls back to the status code and to network errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("x", { status: 500 })));
    expect(await build().onConfirm!()).toBe("Couldn't open applications (HTTP 500).");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await build().onConfirm!()).toBe("offline");
  });
});
