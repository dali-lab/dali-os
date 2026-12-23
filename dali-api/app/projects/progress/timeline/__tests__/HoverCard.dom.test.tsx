// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TASK_STATUSES } from "~/projects/lib/task-board";
import { dotOf } from "../../__tests__/status-dots";
import { HoverBody } from "../HoverCard";
import { toneOf, type HoverModel } from "../hover";

const body = (model: HoverModel) => {
  const el = document.createElement("div");
  el.innerHTML = renderToStaticMarkup(<HoverBody model={model} />);
  return el;
};
const COLORS = ["backlog", "todo", "progress", "review", "done", "cancelled"];

describe("HoverBody status dots", () => {
  it("colors an epic and its stories by status", () => {
    const el = body({
      kind: "epic",
      kicker: "EPIC",
      title: "Accounts",
      status: { tone: "review", label: "In review" },
      summary: "1/2",
      stories: TASK_STATUSES.map((s) => ({ title: s, progress: "0/1", tone: toneOf(s) })),
      unstoried: null,
      hint: null,
    });
    expect(dotOf(el)).toBe("review");
    expect([...el.querySelectorAll("li")].map(dotOf)).toEqual(COLORS);
  });

  it("colors a story and its tasks by status, with the visible Backlog gray", () => {
    const el = body({
      kind: "story",
      kicker: "STORY",
      title: "Login",
      line: null,
      status: { tone: "backlog", label: "Backlog" },
      meta: "0/6",
      tasks: TASK_STATUSES.map((s) => ({ title: s, tone: toneOf(s), owner: null, carried: null })),
      hint: null,
    });
    expect(el.innerHTML).toContain("--os-status-backlog-dot");
    expect([...el.querySelectorAll("li")].map(dotOf)).toEqual(COLORS);
  });
});
