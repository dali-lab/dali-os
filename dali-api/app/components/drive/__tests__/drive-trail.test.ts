import { afterEach, describe, expect, it } from "vitest";
import { driveShellTrail, publishDriveScopes } from "../drive-trail";

const item = (id: string, title: string, parentFolderId: string | null) => ({ id, title, parentFolderId });
const lab = { id: "lab", label: "Lab", items: [item("a", "Alpha", null), item("b", "Beta", "a")] };
const params = (q: string) => new URLSearchParams(q);

afterEach(() => publishDriveScopes(null));

describe("driveShellTrail", () => {
  it("names the drive and folders from the loader's scopes", () => {
    const crumbs = driveShellTrail([lab], params("scope=lab&folder=b"));
    expect(crumbs?.map((c) => c.label)).toEqual(["Drive", "Lab", "Alpha", "Beta"]);
  });

  it("is null without a scope or without scopes", () => {
    expect(driveShellTrail([lab], params(""))).toBeNull();
    expect(driveShellTrail(undefined, params("scope=lab"))).toBeNull();
  });

  it("names Past and Trash, which are places and not drives", () => {
    expect(driveShellTrail([lab], params("scope=trash"))).toEqual([{ label: "Drive", to: "/drive" }, { label: "Trash" }]);
    expect(driveShellTrail(undefined, params("scope=past"))?.map((c) => c.label)).toEqual(["Drive", "Past"]);
  });

  it("stops at the drive for one the loader listed without contents", () => {
    const unloaded = { id: "p1", label: "Atlas", items: [] };
    const crumbs = driveShellTrail([unloaded], params("scope=p1&folder=f1"));
    expect(crumbs?.map((c) => c.label)).toEqual(["Drive", "Atlas"]);
  });

  it("uses the browser's loaded drives so a drive opened later shows its full path", () => {
    const unloaded = { id: "p1", label: "Atlas", items: [] };
    const loaded = { id: "p1", label: "Atlas", items: [item("f0", "Specs", null), item("f1", "Drafts", "f0")] };
    publishDriveScopes([loaded]);
    const crumbs = driveShellTrail([unloaded], params("scope=p1&folder=f1"));
    expect(crumbs?.map((c) => c.label)).toEqual(["Drive", "Atlas", "Specs", "Drafts"]);
  });

  it("falls back to the loader again once the browser's drives are cleared", () => {
    publishDriveScopes([{ id: "p1", label: "Atlas", items: [item("f1", "Drafts", null)] }]);
    publishDriveScopes(null);
    expect(driveShellTrail([{ id: "p1", label: "Atlas", items: [] }], params("scope=p1&folder=f1"))?.map((c) => c.label)).toEqual(["Drive", "Atlas"]);
  });
});
