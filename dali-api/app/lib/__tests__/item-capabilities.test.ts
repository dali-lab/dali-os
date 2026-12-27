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

const base = { workspaceType: "Lab", hasAlumniView: false, canManageSharing: false };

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

  describe("the Core drive", () => {
    const core = { ...base, workspaceType: "Core" };

    it("lets Core edit, organize and delete, and share with manage rights", () => {
      expect(itemCapabilities({ ...core, access: editor, canManageSharing: true })).toEqual({
        view: true,
        edit: true,
        organize: true,
        delete: true,
        share: true,
      });
    });

    it("gives a person named with View only view", () => {
      expect(itemCapabilities({ ...core, access: { ...viewer, sources: [named("View")] } })).toMatchObject({
        view: true,
        edit: false,
        organize: false,
        delete: false,
      });
    });

    it("keeps an alum read-only from the space, but honors an Edit share naming them", () => {
      const fromSpace: AccessSource[] = [{ principal: { type: "space" }, permission: "Edit", from: "space" }];
      expect(itemCapabilities({ ...core, hasAlumniView: true, access: { ...editor, sources: fromSpace } }).edit).toBe(false);
      expect(itemCapabilities({ ...core, hasAlumniView: true, access: { ...editor, sources: [named("Edit")] } })).toMatchObject({
        edit: true,
        organize: true,
        delete: true,
      });
    });
  });

  describe("alumni in the Lab drive", () => {
    it("are read-only when edit comes from the space or a link", () => {
      const sources: AccessSource[] = [
        { principal: { type: "space" }, permission: "Edit", from: "space" },
        { principal: { type: "link", linkAccess: "LabMembers" }, permission: "Edit", from: "direct" },
      ];
      expect(itemCapabilities({ ...base, hasAlumniView: true, access: { ...editor, sources } })).toMatchObject({
        view: true,
        edit: false,
        organize: false,
        delete: false,
      });
    });

    it("are read-only when no sources were computed", () => {
      expect(itemCapabilities({ ...base, hasAlumniView: true, access: editor }).edit).toBe(false);
    });

    it("keep edit when a share names them with Edit, directly or from a folder", () => {
      for (const from of ["direct", "folder"] as const) {
        const sources = [{ ...named("Edit", "group"), from }];
        expect(itemCapabilities({ ...base, hasAlumniView: true, access: { ...editor, sources } })).toMatchObject({
          edit: true,
          organize: true,
          delete: true,
        });
      }
    });

    it("stay read-only when the share that names them is view-only", () => {
      expect(itemCapabilities({ ...base, hasAlumniView: true, access: { ...editor, sources: [named("View")] } }).edit).toBe(false);
    });

    it("are not restricted outside the Lab drive", () => {
      expect(itemCapabilities({ ...base, workspaceType: "Project", hasAlumniView: true, access: editor }).edit).toBe(true);
    });
  });

  it("takes edit, organize, delete and share from everyone in an ended space", () => {
    expect(itemCapabilities({ ...base, access: editor, canManageSharing: true, readOnlySpace: true })).toEqual({
      view: true,
      edit: false,
      organize: false,
      delete: false,
      share: false,
    });
  });
});
