import { describe, expect, it } from "vitest";
import { DEFAULT_HIDDEN_WHEN_OFF, boardPolicy, rejectedStatusMessage, statusRejected } from "../board-policy";
import { statusLabelFor, statusLabelsFor } from "~/lib/task-status-labels";
import { TASK_STATUSES, TASK_STATUS_LABELS } from "../task-board";

describe("status labels per board kind", () => {
  it("maps the outreach statuses to their own words", () => {
    expect(statusLabelsFor("AlumniOutreach")).toEqual({
      Backlog: "Backlog",
      Todo: "Not asked",
      InProgress: "Asked",
      InReview: "Replied",
      Done: "Confirmed",
      Cancelled: "Declined",
    });
  });

  it.each(["Standard", "CoreBoard", "EducationBoard", null, undefined, "Something"])("keeps the default words for %s", (kind) => {
    expect(statusLabelsFor(kind)).toBe(TASK_STATUS_LABELS);
    for (const s of TASK_STATUSES) expect(statusLabelFor(kind, s)).toBe(TASK_STATUS_LABELS[s]);
  });
});

describe("boardPolicy", () => {
  it("treats an unknown or missing kind as Standard", () => {
    expect(boardPolicy(null).kind).toBe("Standard");
    expect(boardPolicy("Nope").kind).toBe("Standard");
  });

  it("Standard keeps deadlines, sprints, all views and the default Show done set", () => {
    const p = boardPolicy("Standard");
    expect(p).toMatchObject({
      deadlineRequired: true,
      sprints: true,
      createStatus: null,
      allowToBacklog: true,
      autoArchive: "after-terminal",
      autoAssignOnProgress: false,
      milestoneBanner: true,
      githubMirror: true,
      domain: true,
    });
    expect(p.views).toEqual(["board", "list", "timeline", "outline"]);
    expect(p.display.hiddenWhenOff).toEqual(DEFAULT_HIDDEN_WHEN_OFF);
    expect(p.display.showDoneLabel).toBe("Show done");
  });

  it("CoreBoard has no timeline or domain and groups by status or owner", () => {
    const p = boardPolicy("CoreBoard");
    expect(p.views).toEqual(["board", "list"]);
    expect(p.domain).toBe(false);
    expect(p.display.groupBy).toEqual(["status", "owner"]);
    expect(p.display.listColumns).toEqual(["status", "sprint", "deadline", "owner", "moved", "blockedBy"]);
  });

  it("EducationBoard groups by offering", () => {
    expect(boardPolicy("EducationBoard").display.groupBy).toEqual(["status", "offering", "owner"]);
    expect(boardPolicy("EducationBoard")).toMatchObject({ sprints: false, milestoneBanner: false, deadlineRequired: true, domain: false });
  });

  describe("AlumniOutreach", () => {
    const p = boardPolicy("AlumniOutreach");

    it("is exempt from deadlines and sprints and auto-assigns on Asked", () => {
      expect(p).toMatchObject({ deadlineRequired: false, sprints: false, autoAssignOnProgress: true, createStatus: "Todo" });
    });

    it("archives after the initiative ends, not after a terminal status", () => {
      expect(p.autoArchive).toBe("after-initiative-end");
    });

    it("shows Board and List only, with no milestone banner, GitHub mirror or domain", () => {
      expect(p.views).toEqual(["board", "list"]);
      expect(p).toMatchObject({ milestoneBanner: false, githubMirror: false, domain: false });
    });

    it("hides To backlog and rejects Backlog", () => {
      expect(p.allowToBacklog).toBe(false);
      expect(statusRejected("AlumniOutreach", "Backlog")).toBe(true);
      expect(rejectedStatusMessage("AlumniOutreach", "Backlog")).toBe("Backlog is not used on this board");
      expect(rejectedStatusMessage("AlumniOutreach", "Todo")).toBeNull();
      expect(rejectedStatusMessage("Standard", "Backlog")).toBeNull();
    });

    it("offers Status, Initiative and Owner groups and the outreach list columns", () => {
      expect(p.display.groupBy).toEqual(["status", "initiative", "owner"]);
      expect(p.display.listColumns).toEqual(["alum", "initiative", "role", "status", "lastEmail", "owner"]);
    });

    it("Show declined hides only Cancelled so Confirmed stays visible", () => {
      expect(p.display.hiddenWhenOff).toEqual(["Cancelled"]);
      expect(p.display.showDoneLabel).toBe("Show declined");
    });
  });
});

describe("epicManagement", () => {
  it("is on for Standard boards only", () => {
    expect(boardPolicy("Standard").epicManagement).toBe(true);
    expect(boardPolicy(null).epicManagement).toBe(true);
    expect(boardPolicy("CoreBoard").epicManagement).toBe(false);
    expect(boardPolicy("EducationBoard").epicManagement).toBe(false);
    expect(boardPolicy("AlumniOutreach").epicManagement).toBe(false);
  });
});
