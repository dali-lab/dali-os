import { describe, expect, it } from "vitest";
import { activeSpaceFor, describeSpace } from "../space-of-scope";

const at = new Date("2026-01-01T00:00:00Z");
const item = (type: string, id: string, parentFolderId: string | null, title = id, iconEmoji: string | null = null) =>
  ({ type, id, title, parentFolderId, iconEmoji, updatedAt: at, href: "/x" }) as never;

const projects = {
  id: "projects",
  label: "Projects",
  iconEmoji: null,
  scopeAudience: "Project members",
  items: [item("folder", "p1", null, "Bike Share", "🚲"), item("folder", "sub", "p1"), item("doc", "d", "sub")],
};
const education = { id: "education", label: "Education", iconEmoji: null, items: [item("folder", "c1", null, "Intro")] };
const lab = { id: "lab", label: "Lab-wide", iconEmoji: null, items: [] };

describe("describeSpace", () => {
  it("is My Drive, Lab and Core by drive", () => {
    expect(describeSpace({ ...lab, id: "mine", label: "My Drive" }, null)).toMatchObject({ kind: "mine" });
    expect(describeSpace(lab, "anything")).toMatchObject({ kind: "lab" });
    expect(describeSpace({ ...lab, id: "core", label: "Core" }, null)).toMatchObject({ kind: "core" });
  });

  it("finds the project a folder belongs to, however deep", () => {
    expect(describeSpace(projects, "p1")).toEqual({ kind: "project", id: "p1", name: "Bike Share", iconEmoji: "🚲" });
    expect(describeSpace(projects, "sub")).toMatchObject({ kind: "project", id: "p1" });
  });

  it("finds a course the same way", () => {
    expect(describeSpace(education, "c1")).toMatchObject({ kind: "course", id: "c1", name: "Intro" });
  });

  it("titles the group listings and other drives by their own label", () => {
    expect(describeSpace(projects, null)).toMatchObject({ title: "Your projects", subtitle: "Project members" });
    expect(describeSpace({ ...projects, id: "projects-all" }, null)).toMatchObject({ title: "All projects" });
    expect(describeSpace(education, null)).toMatchObject({ title: "All courses" });
    expect(describeSpace({ id: "shared", label: "Shared with me", iconEmoji: null, items: [], scopeAudience: "Shared with you" }, null)).toMatchObject({ title: "Shared with me", subtitle: "Shared with you" });
  });

  it("is nothing for a drive that is not loaded", () => {
    expect(describeSpace(null, null)).toBeNull();
  });
});

describe("activeSpaceFor", () => {
  it("lights the matching row", () => {
    expect(activeSpaceFor(null, null)).toEqual({ kind: "home" });
    expect(activeSpaceFor(lab, null)).toEqual({ kind: "lab" });
    expect(activeSpaceFor(projects, "sub")).toEqual({ kind: "project", id: "p1" });
    expect(activeSpaceFor(education, "c1")).toEqual({ kind: "course", id: "c1" });
    expect(activeSpaceFor({ ...projects, id: "projects-all" }, null)).toEqual({ kind: "all-projects" });
    expect(activeSpaceFor(education, null)).toEqual({ kind: "all-courses" });
  });

  it("lights nothing for a drive the column does not list", () => {
    expect(activeSpaceFor({ ...lab, id: "favorites" }, null)).toEqual({ kind: "other" });
    expect(activeSpaceFor(projects, null)).toEqual({ kind: "other" });
  });
});
