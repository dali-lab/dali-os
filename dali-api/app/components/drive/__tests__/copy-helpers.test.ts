import { afterEach, describe, expect, it, vi } from "vitest";
import { copiedToast } from "~/components/drive/action-toast";
import { copyDriveItem } from "~/components/drive/move-item";
import { restoredViewMode } from "~/components/drive/browser-items";
import type { DriveItem } from "~/drive/lib/drive.server";

const item = (type: string) => ({ type, id: "i1", title: "T", parentFolderId: null, iconEmoji: null, updatedAt: new Date(), href: "/x" }) as DriveItem;

afterEach(() => vi.unstubAllGlobals());

describe("copiedToast", () => {
  it("names the copy and where it went", () => {
    expect(copiedToast({ title: "Plan", destination: "Bike Share ▸ Docs" })).toBe("Copied “Plan” to Bike Share ▸ Docs");
  });

  it("says how many items came along with a folder, and drops an unknown destination", () => {
    expect(copiedToast({ title: "Reports", destination: "Lab", inside: 7 })).toBe("Copied “Reports” and 7 items inside to Lab");
    expect(copiedToast({ title: "Reports", inside: 1 })).toBe("Copied “Reports” and 1 item inside");
  });
});

describe("copyDriveItem", () => {
  it("posts the item and its destination to the copy route", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    await copyDriveItem(item("doc"), "folder-1");
    await copyDriveItem(item("file"), null, { workspaceType: "Member", workspaceId: "u1" });
    const bodies = fetchMock.mock.calls.map((c) => [c[0], JSON.parse((c[1] as RequestInit).body as string)]);
    expect(bodies[0]).toEqual(["/api/drive/copy", { item: { type: "page", id: "i1" }, target: { folderId: "folder-1" } }]);
    expect(bodies[1][1]).toEqual({ item: { type: "file", id: "i1" }, target: { folderId: null, drive: { workspaceType: "Member", workspaceId: "u1" } } });
  });
});

describe("restoredViewMode", () => {
  it("keeps the saved choice by default, and columns on a wide screen", () => {
    expect(restoredViewMode("grid", false)).toBe("grid");
    expect(restoredViewMode(null, false)).toBe("columns");
    expect(restoredViewMode(null, true)).toBe("list");
  });

  it("opens the spaces layout on the list, where Owner and Who can see it live, unless the viewer chose the grid", () => {
    expect(restoredViewMode("columns", false, true)).toBe("list");
    expect(restoredViewMode(null, false, true)).toBe("list");
    expect(restoredViewMode("grid", false, true)).toBe("grid");
  });
});
