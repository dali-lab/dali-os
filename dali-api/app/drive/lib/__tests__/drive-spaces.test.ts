import { describe, it, expect } from "vitest";
import {
  DRIVE_SPACES,
  visibleDriveSpaces,
  isProcessRootSpace,
  isVirtualSpace,
  FAVORITES_SPACE_KEY,
  SHARED_SPACE_KEY,
  sharedSpaceItems,
  type DriveSpaceDef,
} from "~/drive/lib/drive-spaces";
import type { RoleFlags } from "~/lib/nav-areas";
import type { DriveItem } from "~/drive/lib/drive.server";

// ── Fixture role flags ────────────────────────────────────────────────────────

const NOBODY: RoleFlags = {
  isCore: false,
  isAdmin: false,
  isDomainLead: false,
  isInterviewer: false,
  canViewForms: false,
  canViewStaffing: false,
  hasHiringAccess: false,
  hasActiveHiringAccess: false,
  isLabMentor: false,
  isInstructor: false,
  hasAlumniView: false,
};

const CORE: RoleFlags = {
  ...NOBODY,
  isCore: true,
  canViewForms: true,
  canViewStaffing: true,
  hasHiringAccess: true,
};

const HIRING_ONLY: RoleFlags = {
  ...NOBODY,
  hasHiringAccess: true,
};

// ── Registry shape ────────────────────────────────────────────────────────────

describe("DRIVE_SPACES registry", () => {
  it("has a unique key for every space", () => {
    const keys = DRIVE_SPACES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("contains exactly the expected keys in order", () => {
    expect(DRIVE_SPACES.map((s) => s.key)).toEqual([
      "mine",
      "favorites",
      "shared",
      "lab",
      "projects",
      "projects-all",
      "education",
      "core",
      "mentorship",
    ]);
  });

  it("every space has a label, icon, and backing", () => {
    for (const space of DRIVE_SPACES) {
      expect(space.label).toBeTruthy();
      expect(space.icon).toBeTruthy();
      expect(space.backing).toBeTruthy();
    }
  });

  it("core is the Core workspace and mentorship a limited root in Lab, each backed by its root folder", () => {
    const core = DRIVE_SPACES.find((s) => s.key === "core") as DriveSpaceDef;
    const mentorship = DRIVE_SPACES.find((s) => s.key === "mentorship") as DriveSpaceDef;
    expect(core).toMatchObject({ backing: "core-workspace", rootKey: "core" });
    expect(mentorship).toMatchObject({ backing: "process-root", rootKey: "mentorship" });
  });

  it("has no Hiring space: Hiring is a folder inside Core", () => {
    expect(DRIVE_SPACES.some((s) => s.key === "hiring")).toBe(false);
  });

  it("root-backed spaces carry no role gate (root sharing decides who sees them)", () => {
    for (const space of DRIVE_SPACES.filter((s) => s.backing === "process-root" || s.backing === "core-workspace")) {
      expect(space.gate).toBeUndefined();
    }
  });

  it("isProcessRootSpace is true only for the Core and Mentorship space ids", () => {
    expect(isProcessRootSpace("core")).toBe(true);
    expect(isProcessRootSpace("hiring")).toBe(false);
    expect(isProcessRootSpace("mentorship")).toBe(true);
    expect(isProcessRootSpace("lab")).toBe(false);
    expect(isProcessRootSpace("mine")).toBe(false);
    expect(isProcessRootSpace("some-project-id")).toBe(false);
  });

  it("mine and lab have no gate (always visible)", () => {
    const mine = DRIVE_SPACES.find((s) => s.key === "mine")!;
    const lab = DRIVE_SPACES.find((s) => s.key === "lab")!;
    expect(mine.gate).toBeUndefined();
    expect(lab.gate).toBeUndefined();
  });
});

// ── visibleDriveSpaces gating ─────────────────────────────────────────────────

describe("visibleDriveSpaces", () => {
  it("always includes mine and lab for any member", () => {
    const keys = visibleDriveSpaces(NOBODY).map((s) => s.key);
    expect(keys).toContain("mine");
    expect(keys).toContain("lab");
  });

  it("always includes projects and education for any member", () => {
    const keys = visibleDriveSpaces(NOBODY).map((s) => s.key);
    expect(keys).toContain("projects");
    expect(keys).toContain("education");
  });

  it("shows the process-root spaces to every viewer; the loader filters them by root access", () => {
    for (const flags of [NOBODY, CORE, HIRING_ONLY]) {
      const keys = visibleDriveSpaces(flags).map((s) => s.key);
      expect(keys).toEqual(["mine", "favorites", "shared", "lab", "projects", "projects-all", "education", "core", "mentorship"]);
    }
  });

  it("shared with me is ungated and backed by shared-with-me", () => {
    const shared = DRIVE_SPACES.find((s) => s.key === "shared")!;
    expect(shared.backing).toBe("shared-with-me");
    expect(shared.gate).toBeUndefined();
    expect(shared.label).toBe("Shared with me");
    for (const flags of [NOBODY, CORE, HIRING_ONLY]) {
      expect(visibleDriveSpaces(flags).map((s) => s.key)).toContain("shared");
    }
  });
});

describe("Favorites space", () => {
  it("sits right under My Drive, ungated, backed by favorites", () => {
    expect(DRIVE_SPACES[1]).toMatchObject({ key: FAVORITES_SPACE_KEY, label: "Favorites", backing: "favorites" });
    expect(DRIVE_SPACES[1].gate).toBeUndefined();
    for (const flags of [NOBODY, CORE, HIRING_ONLY]) {
      expect(visibleDriveSpaces(flags).map((s) => s.key)[1]).toBe("favorites");
    }
  });

  it("is a virtual space, like Shared with me, and nothing else is", () => {
    expect(isVirtualSpace(FAVORITES_SPACE_KEY)).toBe(true);
    expect(isVirtualSpace(SHARED_SPACE_KEY)).toBe(true);
    for (const key of DRIVE_SPACES.map((s) => s.key).filter((k) => k !== "favorites" && k !== "shared")) {
      expect(isVirtualSpace(key)).toBe(false);
    }
    expect(isVirtualSpace("some-project-id")).toBe(false);
  });
});

describe("sharedSpaceItems", () => {
  const doc = (id: string, flags: { sharedWithMe?: boolean; sharedByMe?: boolean }): DriveItem => ({
    type: "doc",
    id,
    title: id,
    parentFolderId: null,
    iconEmoji: null,
    updatedAt: new Date(0),
    href: `/documents/${id}`,
    ...flags,
  });
  const items = [
    doc("received", { sharedWithMe: true }),
    doc("granted", { sharedByMe: true }),
    doc("both", { sharedWithMe: true, sharedByMe: true }),
  ];

  it("keeps pages shared with the viewer, including ones they re-shared, and leaves out pages they only shared", () => {
    expect(sharedSpaceItems(items).map((i) => i.id)).toEqual(["received", "both"]);
  });

  it("keeps uploaded files shared with the viewer", () => {
    const file = (id: string, sharedWithMe?: boolean): DriveItem => ({
      type: "file",
      id,
      title: id,
      parentFolderId: null,
      iconEmoji: null,
      updatedAt: new Date(0),
      href: `/documents/file/${id}`,
      sharedWithMe,
    });
    expect(sharedSpaceItems([file("received", true), file("mine-only", undefined)]).map((i) => i.id)).toEqual([
      "received",
    ]);
  });

  it("drops anything that is not a flagged doc", () => {
    const folder: DriveItem = { ...doc("f", {}), type: "folder" } as DriveItem;
    expect(sharedSpaceItems([folder, doc("plain", {})])).toEqual([]);
  });
});
