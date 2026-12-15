import { describe, expect, it } from "vitest";
import {
  ACTION_TOAST_MS,
  destinationLabel,
  driveName,
  movedToast,
  pathLabel,
  quoted,
  restoredToast,
  trashedToast,
} from "~/components/drive/action-toast";

describe("quoted", () => {
  it("wraps a title in typographic quotes", () => {
    expect(quoted("Weekly sync")).toBe("“Weekly sync”");
  });

  it("calls an empty or blank title Untitled", () => {
    expect(quoted("")).toBe("“Untitled”");
    expect(quoted("   ")).toBe("“Untitled”");
    expect(quoted(null)).toBe("“Untitled”");
    expect(quoted(undefined)).toBe("“Untitled”");
  });
});

describe("pathLabel", () => {
  it("joins with the arrow and skips empty parts", () => {
    expect(pathLabel(["Core", "Meetings"])).toBe("Core ▸ Meetings");
    expect(pathLabel(["Core", "", "Weekly"])).toBe("Core ▸ Weekly");
    expect(pathLabel(["Core"])).toBe("Core");
  });
});

describe("movedToast", () => {
  it("names one item and where it went", () => {
    expect(movedToast({ titles: ["Weekly sync"], destination: "Core ▸ Meetings" })).toBe(
      "Moved “Weekly sync” to Core ▸ Meetings",
    );
  });

  it("counts several items", () => {
    expect(movedToast({ titles: ["a", "b", "c", "d"], destination: "Core ▸ Meetings" })).toBe(
      "Moved 4 items to Core ▸ Meetings",
    );
  });

  it("says how many of the attempted items landed", () => {
    expect(movedToast({ titles: ["a", "b", "c"], attempted: 4, destination: "Core ▸ Meetings" })).toBe(
      "Moved 3 of 4 items to Core ▸ Meetings",
    );
    expect(movedToast({ titles: ["a"], attempted: 2, destination: "Core" })).toBe("Moved 1 of 2 items to Core");
  });

  it("leaves the destination off when it is unknown", () => {
    expect(movedToast({ titles: ["X"] })).toBe("Moved “X”");
    expect(movedToast({ titles: ["X"], destination: null })).toBe("Moved “X”");
    expect(movedToast({ titles: ["a", "b", "c", "d"], destination: "" })).toBe("Moved 4 items");
    expect(movedToast({ titles: ["a", "b"], attempted: 3 })).toBe("Moved 2 of 3 items");
  });

  it("titles an untitled item", () => {
    expect(movedToast({ titles: [""], destination: "Lab" })).toBe("Moved “Untitled” to Lab");
  });
});

describe("trashedToast", () => {
  it("names one item", () => {
    expect(trashedToast([{ title: "Notes" }])).toBe("Moved “Notes” to Trash");
  });

  it("counts several", () => {
    expect(trashedToast([{ title: "a" }, { title: "b" }, { title: "c" }, { title: "d" }])).toBe("Moved 4 items to Trash");
  });
});

describe("restoredToast", () => {
  it("names one item or counts several", () => {
    expect(restoredToast(["Notes"])).toBe("Restored “Notes”");
    expect(restoredToast(["a", "b", "c", "d"])).toBe("Restored 4 items");
  });
});

describe("destinationLabel", () => {
  const scope = {
    label: "Core",
    rootFolderId: "core-root",
    items: [
      { id: "meetings", title: "Meetings", parentFolderId: "core-root" },
      { id: "weekly", title: "Weekly", parentFolderId: "meetings" },
      { id: "blank", title: "", parentFolderId: "core-root" },
    ],
  };

  it("names the drive alone for its top level", () => {
    expect(destinationLabel(scope, null)).toBe("Core");
    expect(destinationLabel(scope, "core-root")).toBe("Core");
  });

  it("walks the folder chain up to the drive root", () => {
    expect(destinationLabel(scope, "meetings")).toBe("Core ▸ Meetings");
    expect(destinationLabel(scope, "weekly")).toBe("Core ▸ Meetings ▸ Weekly");
  });

  it("titles an unnamed folder", () => {
    expect(destinationLabel(scope, "blank")).toBe("Core ▸ Untitled folder");
  });

  it("stops at a folder it can't find", () => {
    expect(destinationLabel(scope, "gone")).toBe("Core");
  });

  it("does not loop on a cycle", () => {
    const loop = {
      label: "Lab",
      items: [
        { id: "a", title: "A", parentFolderId: "b" },
        { id: "b", title: "B", parentFolderId: "a" },
      ],
    };
    expect(destinationLabel(loop, "a")).toBe("Lab ▸ B ▸ A");
  });

  it("works for a scope with no root folder", () => {
    const lab = { label: "Lab", items: [{ id: "f", title: "Ops", parentFolderId: null }] };
    expect(destinationLabel(lab, "f")).toBe("Lab ▸ Ops");
  });
});

describe("ACTION_TOAST_MS", () => {
  it("is long enough to reach for Undo", () => {
    expect(ACTION_TOAST_MS).toBe(8000);
  });
});

describe("movedToast with renamed items", () => {
  it("says the new name for a single item the server numbered", () => {
    expect(movedToast({ titles: ["Report"], destination: "Research", renamedTo: ["Report 2"] })).toBe("Moved “Report” to Research as “Report 2”");
  });

  it("counts renames in a batch", () => {
    expect(movedToast({ titles: ["A", "B"], destination: "Research", renamedTo: ["A 2"] })).toBe("Moved 2 items to Research, 1 renamed to avoid a clash");
  });
});

describe("restoredToast and trashedToast", () => {
  it("says where a restored item landed when its folder could not come back", () => {
    expect(restoredToast(["Plan"], "Lab-wide")).toBe("Restored “Plan” to Lab-wide");
    expect(restoredToast(["Plan"])).toBe("Restored “Plan”");
  });

  it("mentions what went into Trash with a single folder", () => {
    expect(trashedToast([{ title: "Research" }], 3)).toBe("Moved “Research” and 3 items inside to Trash");
    expect(trashedToast([{ title: "Research" }], 1)).toBe("Moved “Research” and 1 item inside to Trash");
    expect(trashedToast([{ title: "A" }, { title: "B" }], 3)).toBe("Moved 2 items to Trash");
  });
});

describe("driveName", () => {
  const scopes = [
    { id: "lab", label: "Lab-wide", items: [] },
    { id: "projects", label: "Projects", items: [{ id: "bs", title: "Bike Share", parentFolderId: null }] },
    { id: "education", label: "Education", items: [{ id: "c1", title: "Intro to Design", parentFolderId: null }] },
  ];

  it("names each kind of drive", () => {
    expect(driveName(scopes, { workspaceType: "Lab", workspaceId: null })).toBe("Lab-wide");
    expect(driveName(scopes, { workspaceType: "Project", workspaceId: "bs" })).toBe("Bike Share");
    expect(driveName(scopes, { workspaceType: "EducationOffering", workspaceId: "c1" })).toBe("Intro to Design");
    expect(driveName(scopes, { workspaceType: "Member", workspaceId: "me" })).toBe("My Drive");
  });

  it("finds a project that is under All projects", () => {
    const withAll = [...scopes, { id: "projects-all", label: "All projects", items: [{ id: "ot", title: "Other Project", parentFolderId: null }] }];
    expect(driveName(withAll, { workspaceType: "Project", workspaceId: "ot" })).toBe("Other Project");
  });

  it("falls back to a plain phrase for a project the viewer cannot see", () => {
    expect(driveName(scopes, { workspaceType: "Project", workspaceId: "other" })).toBe("its project");
  });
});
