import { describe, expect, it } from "vitest";
import { boardPathFor, taskHref, taskIdFromLink, taskIdFromParams } from "../task-href";

describe("taskHref", () => {
  it("opens a project task beside its board", () => {
    expect(taskHref({ id: "t1", projectId: "p1", projectKind: "Standard" })).toBe("/projects/p1?side=task:t1");
    expect(taskHref({ id: "t1", projectId: "p1" })).toBe("/projects/p1?side=task:t1");
  });

  it("sends Core and Education board tasks to their own pages", () => {
    expect(taskHref({ id: "t1", projectId: "core", projectKind: "CoreBoard" })).toBe("/core?side=task:t1");
    expect(taskHref({ id: "t1", projectId: "edu", projectKind: "EducationBoard" })).toBe(
      "/education/taskboard?side=task:t1",
    );
    expect(taskHref({ id: "t1", projectId: "a1", projectKind: "AlumniOutreach" })).toBe("/core/alumni?side=task:t1");
  });
});

describe("taskIdFromLink", () => {
  it.each([
    ["/projects/p1?side=task:t1", "t1"],
    ["/projects/p1?tab=board&task=t2", "t2"],
    ["/core?task=t3", "t3"],
    ["/education/taskboard?side=task:t4", "t4"],
    ["/projects/p1", null],
    ["/projects/p1?side=doc:d1", null],
    ["/projects/p1?side=task:", null],
    [null, null],
  ])("%s -> %s", (link, id) => {
    expect(taskIdFromLink(link)).toBe(id);
  });
});

describe("boardPathFor", () => {
  it("keeps the ?task= deep link when a board project page redirects", () => {
    expect(boardPathFor("EducationBoard", "https://os.test/projects/edu?tab=board&task=t1")).toBe(
      "/education/taskboard?task=t1",
    );
    expect(boardPathFor("CoreBoard", "https://os.test/projects/core?task=t1")).toBe("/core?task=t1");
    expect(boardPathFor("EducationBoard", "https://os.test/projects/edu")).toBe("/education/taskboard");
    expect(boardPathFor("AlumniOutreach", "https://os.test/projects/a1?task=t1")).toBe("/core/alumni?task=t1");
  });

  it("carries a side panel task link through the redirect", () => {
    expect(boardPathFor("CoreBoard", "https://os.test/projects/core?side=task:t1")).toBe("/core?task=t1");
  });
});

describe("taskIdFromParams", () => {
  it.each([
    ["side=task:t1", "t1"],
    ["task=t2", "t2"],
    ["side=task:t1&task=t2", "t1"],
    ["side=story:s1", null],
    ["side=task:", null],
    ["", null],
  ])("%s -> %s", (query, id) => {
    expect(taskIdFromParams(new URLSearchParams(query))).toBe(id);
  });
});
