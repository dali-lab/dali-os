import { describe, it, expect } from "vitest";
import { itemCapabilities } from "../item-capabilities";
import type { AccessSource } from "../pageAccess.server";

const viewer = { canView: true, canEdit: false };
const editor = { canView: true, canEdit: true };
const named = (permission: AccessSource["permission"], type: "user" | "group" = "user"): AccessSource => ({
  principal: { type, id: "x" },
  permission,
  from: "direct",
});

const base = { workspaceType: "Lab", isAlumni: false, canManageSharing: false };

describe("itemCapabilities", () => {
  it("gives nothing to someone who cannot view", () => {
    expect(itemCapabilities({ ...base, access: { canView: false, canEdit: false }, canManageSharing: true })).toEqual({
      view: false,
      edit: false,
      organize: false,
      delete: false,
      share: false,
    });
  });

  it("lets a viewer look but not change anything", () => {
    expect(itemCapabilities({ ...base, access: viewer })).toEqual({
      view: true,
      edit: false,
      organize: false,
      delete: false,
      share: false,
    });
  });

  it("gives an editor edit, organize and delete together, and share only with manage rights", () => {
    expect(itemCapabilities({ ...base, access: editor })).toMatchObject({ edit: true, organize: true, delete: true, share: false });
    expect(itemCapabilities({ ...base, access: editor, canManageSharing: true }).share).toBe(true);
  });

  it("lets a sharing manager share without edit", () => {
    expect(itemCapabilities({ ...base, access: viewer, canManageSharing: true })).toMatchObject({ edit: false, share: true });
  });

  describe("alumni in the Lab drive", () => {
    it("are read-only when edit comes from the space or a link", () => {
      const sources: AccessSource[] = [
        { principal: { type: "space" }, permission: "Edit", from: "space" },
        { principal: { type: "link", linkAccess: "LabMembers" }, permission: "Edit", from: "direct" },
      ];
      expect(itemCapabilities({ ...base, isAlumni: true, access: { ...editor, sources } })).toMatchObject({
        view: true,
        edit: false,
        organize: false,
        delete: false,
      });
    });

    it("are read-only when no sources were computed", () => {
      expect(itemCapabilities({ ...base, isAlumni: true, access: editor }).edit).toBe(false);
    });

    it("keep edit when a share names them with Edit, directly or from a folder", () => {
      for (const from of ["direct", "folder"] as const) {
        const sources = [{ ...named("Edit", "group"), from }];
        expect(itemCapabilities({ ...base, isAlumni: true, access: { ...editor, sources } })).toMatchObject({
          edit: true,
          organize: true,
          delete: true,
        });
      }
    });

    it("stay read-only when the share that names them is view-only", () => {
      expect(itemCapabilities({ ...base, isAlumni: true, access: { ...editor, sources: [named("View")] } }).edit).toBe(false);
    });

    it("are not restricted outside the Lab drive", () => {
      expect(itemCapabilities({ ...base, workspaceType: "Project", isAlumni: true, access: editor }).edit).toBe(true);
    });
  });
});
